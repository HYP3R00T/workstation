// Speech as every engine takes it: a WAV with one channel of 16 bits.

/** The rate speech engines work at. */
export const SPEECH_RATE = 16_000;

export function wavOf(samples: Float32Array, rate = SPEECH_RATE): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at: number, text: string) => {
    for (const [n, letter] of [...text].entries())
      view.setUint8(at + n, letter.charCodeAt(0));
  };
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (const [n, sample] of samples.entries())
    view.setInt16(44 + n * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** What the browser recorded, in whatever format it uses, as speech. */
export async function speechOf(recorded: Blob): Promise<Blob> {
  // Decoding at this rate also changes the sound to it.
  const context = new OfflineAudioContext(1, 1, SPEECH_RATE);
  const sound = await context.decodeAudioData(await recorded.arrayBuffer());
  const one = new Float32Array(sound.length);
  for (let channel = 0; channel < sound.numberOfChannels; channel++)
    for (const [n, sample] of sound.getChannelData(channel).entries())
      one[n] = (one[n] ?? 0) + sample / sound.numberOfChannels;
  return wavOf(one);
}
