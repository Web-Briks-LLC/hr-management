const imageExtension = /\.(?:jpe?g|jfif|png|webp|gif|bmp|tiff?|avif|heic|heif|psd|psb|svg|dng|cr2|nef|arw|eps|ai)$/i;

export const isImageFile = (file: File) =>
    file.type.startsWith('image/') || imageExtension.test(file.name);
