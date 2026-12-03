export const posterFileAccept = 'application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
export const posterFileHint = 'PDF (prima pagina), JPG, PNG o WebP · massimo 10 MB';

const acceptedImages = ['image/jpeg', 'image/png', 'image/webp'];
const maxFileBytes = 10 * 1024 * 1024;
const jpegLimit = 650_000;

async function renderImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Immagine illeggibile. Controlla il file o scegli un’altra locandina.');
  }
  try {
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

function jpegForPoster(canvas) {
  for (const quality of [.84, .74, .64, .54]) {
    const image = canvas.toDataURL('image/jpeg', quality);
    if (image.startsWith('data:image/jpeg;base64,') && image.length <= jpegLimit) return image;
  }
  throw new Error('Locandina troppo complessa. Esporta la prima pagina a una risoluzione più bassa e riprova.');
}

export async function preparePoster(file) {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const image = acceptedImages.includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!file.size || file.size > maxFileBytes || (!pdf && !image)) throw new Error(posterFileHint + '.');

  const canvas = pdf
    ? await (await import('./poster-pdf.mjs')).renderFirstPdfPage(file)
    : await renderImage(file);
  try {
    return jpegForPoster(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
