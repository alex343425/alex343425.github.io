// New icons use WebP. Existing icons still have PNG filenames in the data.
document.addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;

    const source = image.getAttribute('src');
    const pngIcon = /^((?:\.\/)?(?:acc_icon|img|wep)\/[^/?#]+)\.png([?#].*)?$/i;
    if (!pngIcon.test(source)) return;

    // Try WebP before running the page's existing missing-image handler.
    event.stopImmediatePropagation();
    image.src = source.replace(pngIcon, '$1.webp$2');
}, true);
