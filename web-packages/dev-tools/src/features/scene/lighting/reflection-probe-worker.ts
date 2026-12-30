import { convolveFace, type ConvolutionInput } from './reflection-probe-convolution';

self.onmessage = (event: MessageEvent<ConvolutionInput>) => {
  const pixels = convolveFace(event.data);

  self.postMessage(pixels, { transfer: [pixels.buffer] });
};
