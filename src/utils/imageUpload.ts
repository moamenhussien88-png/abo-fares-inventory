export async function compressInvoiceImage(
  file: File
): Promise<{ dataUrl: string; fileName: string }> {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!file.type || !allowedTypes.includes(file.type.toLowerCase())) {
    throw new Error('يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP فقط.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جداً (الحد الأقصى قبل الضغط 12 ميجابايت).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('تعذر قراءة ملف الصورة.'));
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('الملف المحدد ليس صورة صالحة.'));
    image.src = rawDataUrl;
  });

  const maxDim = 1280;
  let targetW = img.naturalWidth || img.width || 800;
  let targetH = img.naturalHeight || img.height || 600;
  if (targetW > maxDim || targetH > maxDim) {
    const ratio = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تجهيز الصورة للرفع.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let compressed = canvas.toDataURL('image/jpeg', 0.78);
  if (compressed.length > 1_600_000) {
    compressed = canvas.toDataURL('image/jpeg', 0.58);
  }
  if (compressed.length > 1_900_000) {
    throw new Error('حجم الصورة بعد الضغط ما زال كبيراً؛ يرجى التقاط صورة أوضح وأصغر.');
  }

  return {
    dataUrl: compressed,
    fileName: (file.name || 'invoice.jpg').slice(0, 100),
  };
}
