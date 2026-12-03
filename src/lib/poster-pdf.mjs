import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', window.location.origin);

export async function renderFirstPdfPage(file) {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('cmaps/', assets).href,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    iccUrl: new URL('iccs/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
    stopAtErrors: true,
  });
  let canvas;
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1500 / Math.max(original.width, original.height) });
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    await page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE, background: '#fff' }).promise;
    return canvas;
  } catch (error) {
    if (canvas) canvas.width = canvas.height = 0;
    if (error?.name === 'PasswordException') throw new Error('Il PDF è protetto da password. Carica una copia senza password.');
    throw new Error('Non riesco a leggere la prima pagina del PDF. Controlla il file o carica un’immagine della locandina.');
  } finally {
    await task.destroy();
  }
}
