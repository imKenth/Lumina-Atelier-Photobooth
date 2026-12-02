/**
 * Asset Catalog for Photo Editor & Template Decorations
 * Organized for clean modular extension.
 */

export const THEME_FRAMES = [
  {
    id: 'none',
    name: 'None (Clean Border)',
    category: 'Minimalist',
    style: 'none',
    borderWidth: 2,
    borderColor: '#C9A227',
  },
  {
    id: 'gold-filigree',
    name: 'Gold Filigree',
    category: 'Minimalist',
    style: 'double',
    borderWidth: 8,
    borderColor: '#D4AF37',
    innerBorderColor: '#064E3B',
    cornerEmbellishment: 'filigree',
  },
  {
    id: 'wedding-lace',
    name: 'Wedding Lace & Ivory',
    category: 'Wedding',
    style: 'ornate',
    borderWidth: 12,
    borderColor: '#F8F6F0',
    accentColor: '#D4AF37',
    motif: 'wedding-rings',
  },
  {
    id: 'birthday-confetti',
    name: 'Birthday Jubilee',
    category: 'Birthday',
    style: 'festive',
    borderWidth: 10,
    borderColor: '#F59E0B',
    accentColor: '#EF4444',
    motif: 'confetti',
  },
  {
    id: 'christmas-pine',
    name: 'Christmas Pine & Holly',
    category: 'Christmas',
    style: 'festive',
    borderWidth: 12,
    borderColor: '#064E3B',
    accentColor: '#DC2626',
    motif: 'holly',
  },
  {
    id: 'floral-eucalyptus',
    name: 'Floral Eucalyptus & Rose',
    category: 'Floral',
    style: 'botanical',
    borderWidth: 10,
    borderColor: '#E2E8F0',
    accentColor: '#059669',
    motif: 'floral-corners',
  },
  {
    id: 'minimal-noir',
    name: 'Minimalist Noir',
    category: 'Minimalist',
    style: 'solid',
    borderWidth: 6,
    borderColor: '#0F172A',
    accentColor: '#64748B',
  },
];

export const PHOTO_FILTERS = [
  {
    id: 'original',
    name: 'Original',
    description: 'Natural studio look',
    css: 'none',
    canvasFilter: '',
    adjustments: { brightness: 0, contrast: 0, saturation: 0, warmth: 0, exposure: 0, blur: 0 },
  },
  {
    id: 'bw',
    name: 'Black & White',
    description: 'Timeless high-contrast monochrome',
    css: 'grayscale(100%) contrast(1.15)',
    canvasFilter: 'grayscale(100%)',
    adjustments: { brightness: 0, contrast: 15, saturation: -100, warmth: 0, exposure: 5, blur: 0 },
  },
  {
    id: 'vintage',
    name: 'Vintage Film',
    description: 'Warm sepia tones with nostalgic grain',
    css: 'sepia(35%) saturate(1.2) contrast(1.05)',
    canvasFilter: 'sepia(35%)',
    adjustments: { brightness: 5, contrast: 5, saturation: 10, warmth: 25, exposure: 0, blur: 0 },
  },
  {
    id: 'warm',
    name: 'Golden Warm',
    description: 'Golden hour radiant glow',
    css: 'sepia(20%) saturate(1.25) brightness(1.05)',
    canvasFilter: 'sepia(20%)',
    adjustments: { brightness: 5, contrast: 0, saturation: 20, warmth: 35, exposure: 5, blur: 0 },
  },
  {
    id: 'cool',
    name: 'Cool Editorial',
    description: 'Crisp, modern oceanic tint',
    css: 'hue-rotate(185deg) saturate(1.1) contrast(1.08)',
    canvasFilter: 'hue-rotate(185deg)',
    adjustments: { brightness: 0, contrast: 8, saturation: 10, warmth: -30, exposure: 0, blur: 0 },
  },
  {
    id: 'soft',
    name: 'Soft Glow',
    description: 'Dreamy flattering soft focus',
    css: 'brightness(1.08) contrast(0.95) saturate(1.05)',
    canvasFilter: '',
    adjustments: { brightness: 8, contrast: -5, saturation: 5, warmth: 10, exposure: 8, blur: 1 },
  },
];

export const EDITOR_STICKERS = [
  { id: 'stk-gold-crest', label: 'Gold Studio Crest', icon: '★', unicode: '👑', color: '#D4AF37' },
  { id: 'stk-cheers', label: 'Cheers & Champagne', icon: '✦', unicode: '🥂', color: '#F59E0B' },
  { id: 'stk-wedding-rings', label: 'Wedding Rings', icon: '❖', unicode: '💍', color: '#E11D48' },
  { id: 'stk-party-popper', label: 'Party Confetti', icon: '🎉', unicode: '🎉', color: '#10B981' },
  { id: 'stk-sparkles', label: 'Magic Sparkles', icon: '✨', unicode: '✨', color: '#FBBF24' },
  { id: 'stk-rose', label: 'Botanical Rose', icon: '🌹', unicode: '🌹', color: '#E11D48' },
  { id: 'stk-camera', label: 'Classic Camera', icon: '📷', unicode: '📷', color: '#064E3B' },
  { id: 'stk-heart', label: 'Golden Heart', icon: '💛', unicode: '💛', color: '#D4AF37' },
];

export const EDITOR_BACKGROUNDS = [
  { id: 'ivory', name: 'Ivory Studio', type: 'color', value: '#FFFFFF', text: '#064E3B', border: '#E2E8F0' },
  { id: 'emerald', name: 'Emerald Royale', type: 'color', value: '#064E3B', text: '#FFFFFF', border: '#D4AF37' },
  { id: 'champagne', name: 'Champagne Silk', type: 'color', value: '#FEF9E7', text: '#422006', border: '#D4AF37' },
  { id: 'midnight', name: 'Midnight Onyx', type: 'color', value: '#0F172A', text: '#F8FAFC', border: '#38BDF8' },
  { id: 'soft-sage', name: 'Soft Sage Botanical', type: 'color', value: '#ECFDF5', text: '#064E3B', border: '#A7F3D0' },
  { id: 'grad-emerald-gold', name: 'Emerald to Gold', type: 'gradient', value: 'linear-gradient(135deg, #064E3B 0%, #022C22 100%)', text: '#FFFFFF', border: '#D4AF37' },
  { id: 'grad-blush', name: 'Rose & Champagne', type: 'gradient', value: 'linear-gradient(135deg, #FFF1F2 0%, #FEF9E7 100%)', text: '#881337', border: '#FDA4AF' },
];

export const FONT_FAMILIES = [
  { id: 'serif-cinzel', name: 'Cinzel / Elegant Serif', value: 'Cinzel, Georgia, serif' },
  { id: 'serif-playfair', name: 'Playfair / Classic Script', value: '"Playfair Display", Didot, serif' },
  { id: 'sans-inter', name: 'Inter / Modern Sans', value: 'Inter, system-ui, sans-serif' },
  { id: 'sans-montserrat', name: 'Montserrat / Clean Bold', value: 'Montserrat, sans-serif' },
  { id: 'cursive-greatvibes', name: 'Great Vibes / Wedding Cursive', value: '"Great Vibes", cursive, serif' },
];
