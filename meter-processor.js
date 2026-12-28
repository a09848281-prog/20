class InputMeterProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.frames = 0; }
  process(inputs, outputs) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    let sum = 0;
    let count = 0;
    for (const channel of input) {
      for (let i = 0; i < channel.length; i += 1) { const value = channel[i]; sum += value * value; count += 1; }
    }
    for (const channel of output) channel.fill(0);
    this.frames += 1;
    if (count > 0 && this.frames % 4 === 0) this.port.postMessage({ rms: Math.sqrt(sum / count) });
    return true;
  }
}
registerProcessor("input-meter-processor", InputMeterProcessor);