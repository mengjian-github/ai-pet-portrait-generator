// Classic worker for the self-hosted MediaPipe CommonJS bundle.
self.exports = {};
self.onmessage = async ({data: bitmap}) => {
  let engine;
  try {
    importScripts('/portrait/vision.js');
    const base = self.location.origin + '/portrait/';
    engine = await self.exports.ImageSegmenter.createFromOptions({
      wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm'
    }, {
      baseOptions: { modelAssetPath: base + 'deeplab.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false
    });
    engine.segment(bitmap, ({categoryMask}) => {
      const {width,height} = categoryMask;
      const alpha = categoryMask.getAsUint8Array().map(v => v === 8 || v === 12 ? 255 : 0);
      self.postMessage({width,height,alpha}, [alpha.buffer]);
    });
  } catch (e) {
    self.postMessage({error:String(e)});
  } finally {
    bitmap.close(); engine?.close(); self.close();
  }
};
