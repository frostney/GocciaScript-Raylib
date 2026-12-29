// SPDX-License-Identifier: GPL-2.0-only

// Reads a WAD's music lump, which is either DMX's MUS format or, as in
// Freedoom, a Standard MIDI File. Both become one list of events in seconds.

export const EVENT_NOTE_OFF = 0;
export const EVENT_NOTE_ON = 1;
export const EVENT_PROGRAM = 2;
export const EVENT_VOLUME = 3;
export const EVENT_PAN = 4;
export const EVENT_BEND = 5;
export const EVENT_NOTES_OFF = 6;

export const PERCUSSION_CHANNEL = 9;

const defaultTempo = 500000; // microseconds in a quarter note
const musTicksPerSecond = 140;
const musPercussionChannel = 15;

const createList = () => ({ times: [], kinds: [], channels: [], a: [], b: [] });

const push = (list, time, kind, channel, a, b): void => {
  list.times.push(time);
  list.kinds.push(kind);
  list.channels.push(channel);
  list.a.push(a);
  list.b.push(b);
};

const controllerEvent = (list, time, channel, controller, value): void => {
  if (controller === 7) push(list, time, EVENT_VOLUME, channel, value, 0);
  else if (controller === 10) push(list, time, EVENT_PAN, channel, value, 0);
  else if (controller === 120 || controller === 123) {
    push(list, time, EVENT_NOTES_OFF, channel, 0, 0);
  }
};

const parseMus = (bytes: Uint8Array) => {
  const list = createList();
  const volumes = new Uint8Array(16).fill(127);
  let offset = bytes[6] | (bytes[7] << 8);
  const end = Math.min(
    bytes.length,
    offset + (bytes[4] | (bytes[5] << 8)),
  );
  let ticks = 0;

  while (offset < end) {
    const status = bytes[offset++];
    // MUS puts percussion on its last channel, MIDI on its tenth
    let channel = status & 15;
    if (channel === musPercussionChannel) channel = PERCUSSION_CHANNEL;
    else if (channel === PERCUSSION_CHANNEL) channel = musPercussionChannel;
    const time = ticks / musTicksPerSecond;
    const kind = (status >> 4) & 7;

    if (kind === 0) {
      push(list, time, EVENT_NOTE_OFF, channel, bytes[offset++] & 127, 0);
    } else if (kind === 1) {
      const note = bytes[offset++];
      if (note & 128) volumes[channel] = bytes[offset++] & 127;
      push(list, time, EVENT_NOTE_ON, channel, note & 127, volumes[channel]);
    } else if (kind === 2) {
      push(list, time, EVENT_BEND, channel, bytes[offset++] >> 1, 0);
    } else if (kind === 3) {
      const system = bytes[offset++];
      if (system === 10 || system === 11) {
        push(list, time, EVENT_NOTES_OFF, channel, 0, 0);
      }
    } else if (kind === 4) {
      const controller = bytes[offset++];
      const value = bytes[offset++] & 127;
      if (controller === 0) {
        push(list, time, EVENT_PROGRAM, channel, value, 0);
      } else if (controller === 3) {
        push(list, time, EVENT_VOLUME, channel, value, 0);
      } else if (controller === 4) {
        push(list, time, EVENT_PAN, channel, value, 0);
      }
    } else if (kind === 6) {
      break;
    }

    if (status & 128) {
      let delay = 0;
      let byte = 0;
      do {
        byte = bytes[offset++];
        delay = delay * 128 + (byte & 127);
      } while (byte & 128);
      ticks += delay;
    }
  }

  return { ...list, length: ticks / musTicksPerSecond };
};

const readUint32 = (bytes: Uint8Array, offset: number): number =>
  bytes[offset] * 16777216 +
  (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];

const readTrack = (bytes, start, end, events): void => {
  let offset = start;
  let tick = 0;
  let running = 0;
  const readLength = (): number => {
    let value = 0;
    let byte = 0;
    do {
      byte = bytes[offset++];
      value = value * 128 + (byte & 127);
    } while (byte & 128 && offset < end);
    return value;
  };

  while (offset < end) {
    tick += readLength();
    let status = bytes[offset];
    if (status & 128) offset += 1;
    else status = running;

    if (status === 0xff) {
      const type = bytes[offset++];
      const length = readLength();
      if (type === 0x51) {
        events.push([
          tick,
          0xff,
          (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2],
          0,
        ]);
      } else if (type === 0x2f) {
        events.push([tick, 0, 0, 0]);
        return;
      }
      offset += length;
    } else if (status === 0xf0 || status === 0xf7) {
      const length = readLength(); // which moves the offset itself
      offset += length;
    } else {
      running = status;
      const a = bytes[offset++];
      const kind = status >> 4;
      const b = kind === 12 || kind === 13 ? 0 : bytes[offset++];
      events.push([tick, status, a, b]);
    }
  }
};

const parseMidi = (bytes: Uint8Array) => {
  const list = createList();
  const division = (bytes[12] << 8) | bytes[13];
  const events = [];
  let offset = 8 + readUint32(bytes, 4);

  while (offset + 8 <= bytes.length) {
    const end = Math.min(
      bytes.length,
      offset + 8 + readUint32(bytes, offset + 4),
    );
    // "MTrk"; any other chunk is skipped, as the format asks
    if (readUint32(bytes, offset) === 0x4d54726b) {
      readTrack(bytes, offset + 8, end, events);
    }
    offset = end;
  }
  // the sort is stable, so tracks keep their order within one tick
  events.sort((left, right) => left[0] - right[0]);

  let time = 0;
  let lastTick = 0;
  let secondsPerTick = defaultTempo / 1000000 / division;
  for (const [tick, status, a, b] of events) {
    time += (tick - lastTick) * secondsPerTick;
    lastTick = tick;
    const channel = status & 15;
    const kind = status >> 4;
    if (status === 0xff) secondsPerTick = a / 1000000 / division;
    else if (kind === 8 || (kind === 9 && b === 0)) {
      push(list, time, EVENT_NOTE_OFF, channel, a, 0);
    } else if (kind === 9) push(list, time, EVENT_NOTE_ON, channel, a, b);
    else if (kind === 11) controllerEvent(list, time, channel, a, b);
    else if (kind === 12) push(list, time, EVENT_PROGRAM, channel, a, 0);
    else if (kind === 14) push(list, time, EVENT_BEND, channel, b, 0);
  }
  return { ...list, length: time };
};

export const parseSong = (bytes: Uint8Array) => {
  const signature = readUint32(bytes, 0);
  if (signature === 0x4d55531a) return parseMus(bytes);
  if (signature === 0x4d546864) return parseMidi(bytes);
  return null;
};
