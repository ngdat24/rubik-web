import type {Appearance} from './skin-effects.js';

export interface PreviewSkin extends Appearance {
  skin_id: string;
  name: string;
}

const catalogs = {
  'white-skin-demo.json': [
    'std_matte_pastel_01',
    'std_glossy_classic_02',
    'std_white_frame_03',
    'std_retro_90s_04',
    'std_high_contrast_05',
  ],
  'blue-skin-demo.json': [
    'rare_carbon_weave_01',
    'rare_natural_wood_02',
    'rare_sandstone_03',
    'rare_geo_hex_04',
    'rare_wave_ripple_06',
    'rare_origami_fold_06',
    'rare_uv_microgroove_07',
  ],
} as const;

export async function loadPreviewSkins(signal: AbortSignal): Promise<PreviewSkin[]> {
  const groups = await Promise.all(Object.entries(catalogs).map(async ([file, slugs]) => {
    const response = await fetch(`${import.meta.env.BASE_URL}assets/${file}`, {signal});
    if (!response.ok) throw new Error(`Không tải được danh mục ${file}`);
    const skins: PreviewSkin[] = await response.json();
    return slugs.map(slug => {
      const skin = skins.find(entry => entry.skin_id === slug);
      if (!skin) throw new Error(`Thiếu skin ${slug}`);
      return skin;
    });
  }));
  return groups.flat();
}
