export type CostGroup = 'production' | 'marketing' | 'operations' | 'other';

export const COST_GROUPS: { key: CostGroup; label: string }[] = [
  { key: 'production', label: 'Manufacturing & Production' },
  { key: 'marketing', label: 'Marketing & Brand' },
  { key: 'operations', label: 'Operations & Logistics' },
  { key: 'other', label: 'Other' },
];

export const DEFAULT_CATEGORIES: { name: string; color: string; group: CostGroup }[] = [
  { name: 'Manufacturing & Production', color: '#4f46e5', group: 'production' },
  { name: 'Fabric & Raw Materials', color: '#7c3aed', group: 'production' },
  { name: 'Printing & Embroidery', color: '#9333ea', group: 'production' },
  { name: 'Product Samples', color: '#c026d3', group: 'production' },
  { name: 'Packaging & Labels', color: '#db2777', group: 'production' },
  { name: 'Branding & Graphic Design', color: '#e11d48', group: 'marketing' },
  { name: 'Website Development & Hosting', color: '#0891b2', group: 'operations' },
  { name: 'Marketing & Advertising', color: '#ea580c', group: 'marketing' },
  { name: 'Photography & Content Creation', color: '#d97706', group: 'marketing' },
  { name: 'Shipping & Delivery', color: '#059669', group: 'operations' },
  { name: 'Storage & Fulfillment', color: '#0d9488', group: 'operations' },
  { name: 'Business Operations', color: '#2563eb', group: 'operations' },
  { name: 'Miscellaneous Expenses', color: '#64748b', group: 'other' },
];

/** Partner identity colours (validated CVD-safe pair: categorical slots 1 & 2). */
export const PARTNER_COLORS = ['#2a78d6', '#eb6834'];

export const COLOR_SWATCHES = [
  '#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948',
  '#0891b2', '#db2777', '#4f46e5', '#64748b',
];

export const ALLOWED_UPLOAD_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'application/pdf': '.pdf',
};

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
