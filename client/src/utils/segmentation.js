import script from '@mediapipe/selfie_segmentation/selfie_segmentation.js?url';
import graph from '@mediapipe/selfie_segmentation/selfie_segmentation.binarypb?url&no-inline';
import portrait from '@mediapipe/selfie_segmentation/selfie_segmentation.tflite?url';
import landscape from '@mediapipe/selfie_segmentation/selfie_segmentation_landscape.tflite?url';
import simd from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.js?url';
import simdWasm from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm?url';
import simdData from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.data?url&no-inline';
import basic from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.js?url';
import basicWasm from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.wasm?url';

const assets = {
    '.binarypb':graph, '.tflite':portrait, '_landscape.tflite':landscape,
    '_solution_simd_wasm_bin.js':simd, '_solution_simd_wasm_bin.wasm':simdWasm,
    '_solution_simd_wasm_bin.data':simdData,
    '_solution_wasm_bin.js':basic, '_solution_wasm_bin.wasm':basicWasm,
};
let loading;
export async function createMask() {
    loading ||= new Promise((resolve,reject) => {
        const tag = document.createElement('script');
        tag.src = script;
        tag.onload = resolve;
        tag.onerror = () => { loading = null; reject(Error('Background assets unavailable')); };
        document.head.appendChild(tag);
    });
    await loading;
    const model = new window.SelfieSegmentation({
        locateFile: name => assets[name.replace('selfie_segmentation','')],
    });
    model.setOptions({modelSelection:1});
    return model;
}
