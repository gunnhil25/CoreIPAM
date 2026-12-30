import { HardwareDevice } from '../types';

export function formatDeviceSpecsForCopy(device: HardwareDevice): string {
  const header = [device.name, device.model ? `(${device.model})` : ''].filter(Boolean).join(' ');
  if (!device.components || device.components.length === 0) {
    return `${header}\nNo components`;
  }

  const lines = device.components.map((comp) => {
    const qty = comp.quantity > 1 ? ` (×${comp.quantity})` : '';
    const label = `${comp.category.trim()}${qty}`;
    const spec = comp.model_spec.trim();
    const summary = comp.summary.trim();

    let detail = '';
    if (spec && summary) {
      detail = spec.toLowerCase() === summary.toLowerCase() ? spec : `${spec} (${summary})`;
    } else {
      detail = spec || summary;
    }

    const customEntries = Object.entries(comp.custom_fields || {}).filter(
      ([k, v]) => k.trim() !== '' && String(v).trim() !== ''
    );
    const customSuffix =
      customEntries.length > 0
        ? ` [${customEntries.map(([k, v]) => `${k.trim()}: ${String(v).trim()}`).join(', ')}]`
        : '';

    return detail ? `- ${label}: ${detail}${customSuffix}` : `- ${label}${customSuffix}`;
  });

  return [header, ...lines].join('\n');
}

export function formatCapacityGb(gb: number, label?: string): string {
  if (label) return label;
  if (gb >= 1000) {
    const tb = gb / 1000;
    return `${Number.isInteger(tb) ? tb : tb.toFixed(1)} TB`;
  }
  return gb > 0 ? `${Math.round(gb)} GB` : '—';
}
