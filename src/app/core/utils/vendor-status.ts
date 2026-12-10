import { WorkspaceAccount } from '../models/api.models';

export type VendorHealth = 'connected' | 'attention' | 'inactive';
export function vendorHealth(v: WorkspaceAccount): VendorHealth {
  if (!v.isActive) return 'inactive';
  return v.tokenStatus?.toLowerCase() === 'valid' ? 'connected' : 'attention';
}
export function vendorHealthLabel(v: WorkspaceAccount): string {
  if (!v.isActive) return 'Inactive';
  if (v.tokenStatus?.toLowerCase() === 'valid') return 'Verified';
  return v.tokenStatus || 'Needs verification';
}
