const careSymbols = {
  wash30: ['Lavaggio a 30 °C', 'M2 7l3 13h14l3-13M3 11q2-3 4 0t4 0t4 0t4 0l2-1', '30'],
  wash40: ['Lavaggio a 40 °C', 'M2 7l3 13h14l3-13M3 11q2-3 4 0t4 0t4 0t4 0l2-1', '40'],
  wash60: ['Lavaggio a 60 °C', 'M2 7l3 13h14l3-13M3 11q2-3 4 0t4 0t4 0t4 0l2-1', '60'],
  noWash: ['Non lavare', 'M2 7l3 13h14l3-13M3 11q2-3 4 0t4 0t4 0t4 0l2-1M3 3l18 18M21 3L3 21'],
  bleach: ['Candeggio consentito', 'M12 3L2 21h20Z'],
  noBleach: ['Non candeggiare', 'M12 3L2 21h20ZM3 3l18 18M21 3L3 21'],
  dry: ['Asciugatrice a bassa temperatura', 'M3 3h18v18H3ZM20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', '•'],
  noDry: ['Non usare l’asciugatrice', 'M3 3h18v18H3ZM20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM2 2l20 20M22 2L2 22'],
  iron: ['Stirare a bassa temperatura', 'M9 6h10q2 0 2 3v10H3q1-6 7-6h11', '•'],
  noIron: ['Non stirare', 'M9 6h10q2 0 2 3v10H3q1-6 7-6h11M3 3l18 18M21 3L3 21'],
  dryClean: ['Lavaggio a secco (P)', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z', 'P'],
  noDryClean: ['Non lavare a secco', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 2l20 20M22 2L2 22'],
};

const careIconLimit = 12;
const careElementKey = icon => 'icon_' + icon.id;

function normalizeCareIcons(icons) {
  if (!Array.isArray(icons)) return [];
  const ids = new Set();
  return icons.filter(icon => {
    if (!icon || typeof icon.id !== 'string' || !/^[a-z0-9-]{1,60}$/i.test(icon.id) || ids.has(icon.id)) return false;
    const validSymbol = Object.hasOwn(careSymbols, icon.symbol);
    const validImage = typeof icon.name === 'string' && typeof icon.src === 'string' &&
      icon.src.length <= 100_000 && /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(icon.src);
    if (!validSymbol && !validImage) return false;
    ids.add(icon.id);
    return true;
  }).slice(0, careIconLimit);
}

function careGraphic(icon) {
  if (!Object.hasOwn(careSymbols, icon.symbol)) {
    const img = document.createElement('img');
    img.src = icon.src;
    img.alt = icon.name;
    return img;
  }
  const [name, path, mark] = careSymbols[icon.symbol];
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', name);
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('d', path);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-width', '1.5');
  line.setAttribute('stroke-linejoin', 'round');
  svg.append(line);
  if (mark) {
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', icon.symbol === 'iron' ? '14' : '12');
    text.setAttribute('y', icon.symbol.startsWith('wash') ? '18' : '15');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-family', 'Arial, sans-serif');
    text.setAttribute('font-size', icon.symbol.startsWith('wash') ? '6' : '9');
    text.setAttribute('font-weight', 'bold');
    text.textContent = mark;
    svg.append(text);
  }
  return svg;
}

async function readCareIcon(file) {
  const validTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
  if (!(validTypes.includes(file.type) || (!file.type && /\.(png|jpe?g|webp|svg)$/i.test(file.name))) || file.size > 2_000_000) {
    throw new Error('Scegli un file PNG, JPG, WebP o SVG fino a 2 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('Formato immagine non valido.');
    const ratio = Math.min(128 / img.naturalWidth, 128 / img.naturalHeight, 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { name: file.name.slice(0, 150), src: canvas.toDataURL('image/png') };
  } catch {
    throw new Error('Impossibile leggere l’immagine.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
