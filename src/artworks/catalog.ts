export type ArtworkTheme = 'dark' | 'light';

export type ArtworkFamily =
  | 'dither'
  | 'wireframe'
  | 'plexus'
  | 'flow'
  | 'chromatic';

export interface ArtworkMeta {
  id: string;
  index: string;
  label: string;
  theme: ArtworkTheme;
  background: string;
  accent: string;
  family: ArtworkFamily;
}

export const cathedralEye: ArtworkMeta = { id: 'cathedral-eye', index: '09', label: 'Realistic Human 3D', theme: 'dark', background: '#000000', accent: '#ffffff', family: 'dither' };
