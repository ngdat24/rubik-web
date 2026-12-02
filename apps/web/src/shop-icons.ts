const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function toHex(color: number | string): string {
  if (typeof color === 'string') return color;
  return '#' + (color & 0xffffff).toString(16).padStart(6, '0');
}

export function cbCoinSvg(size = 20): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 28 28',
    width: size,
    height: size,
    'aria-hidden': 'true',
    class: 'shop-svg-icon shop-svg-coin'
  });
  svg.append(
    svgEl('circle', {cx: 14, cy: 14, r: 12.5, fill: '#091326'}),
    svgEl('circle', {cx: 14, cy: 14, r: 10.5, fill: '#f59e0b'}),
    svgEl('circle', {cx: 14, cy: 13.5, r: 8.8, fill: '#fde047'}),
    svgEl('circle', {cx: 14, cy: 14, r: 6.8, fill: '#f59e0b', opacity: '0.45'}),
    svgEl('polygon', {
      points: '14,7.5 15.8,11.6 20.2,12 16.9,14.9 17.9,19.2 14,16.9 10.1,19.2 11.1,14.9 7.8,12 12.2,11.6',
      fill: '#fffbeb',
      stroke: '#b45309',
      'stroke-width': 0.9,
      'stroke-linejoin': 'round'
    })
  );
  return svg;
}

export function znGemSvg(size = 20): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 28 28',
    width: size,
    height: size,
    'aria-hidden': 'true',
    class: 'shop-svg-icon shop-svg-gem'
  });
  svg.append(
    svgEl('polygon', {
      points: '14,1.5 25,11 14,26.5 3,11',
      fill: '#020617',
      'stroke-linejoin': 'round'
    }),
    svgEl('polygon', {points: '14,3.5 22.8,11 14,24 5.2,11', fill: '#8b5cf6'}),
    svgEl('polygon', {points: '14,3.5 22.8,11 14,11', fill: '#67e8f9'}),
    svgEl('polygon', {points: '14,3.5 5.2,11 14,11', fill: '#22d3ee'}),
    svgEl('polygon', {points: '14,11 22.8,11 14,24', fill: '#6366f1'}),
    svgEl('polygon', {points: '14,11 5.2,11 14,24', fill: '#a855f7'}),
    svgEl('polygon', {points: '14,7 18.2,11 14,17.5 9.8,11', fill: '#e0f2fe', opacity: '0.78'})
  );
  return svg;
}

/**
 * Vẽ khối Rubik 3D isometric bằng SVG theo mảng 6 màu (U, R, F, D, L, B).
 * Hiển thị 3 mặt chính (U trên, F trái, R phải) dạng lưới N×N + dải 3 chấm màu phụ (D, L, B).
 */
export function isometricCubeSvg(palette: ReadonlyArray<number | string>, gridSize: 2 | 3 = 3): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'shop-cube-visual';
  wrap.setAttribute('aria-hidden', 'true');

  const u = toHex(palette[0] ?? 0xffffff);
  const r = toHex(palette[1] ?? 0xdc2626);
  const f = toHex(palette[2] ?? 0x16a34a);
  const d = toHex(palette[3] ?? 0xfacc15);
  const l = toHex(palette[4] ?? 0xf97316);
  const b = toHex(palette[5] ?? 0x2563eb);

  const svg = svgEl('svg', {
    viewBox: '0 0 120 116',
    width: 112,
    height: 108,
    class: 'shop-cube-svg',
    'aria-hidden': 'true'
  });

  // Đổ bóng đáy khối
  svg.append(svgEl('ellipse', {cx: 60, cy: 104, rx: 36, ry: 8, fill: '#091326', opacity: '0.45'}));

  // Hình lục giác viền nhựa ngoài
  const cx = 60;
  const cy = 54;
  const s = 42;
  const dx = s * 0.866;
  const dy = s * 0.5;

  type Pt = readonly [number, number];
  const pTop: Pt = [cx, cy - s];
  const pRightTop: Pt = [cx + dx, cy - dy];
  const pRightBot: Pt = [cx + dx, cy + dy];
  const pBot: Pt = [cx, cy + s];
  const pLeftBot: Pt = [cx - dx, cy + dy];
  const pLeftTop: Pt = [cx - dx, cy - dy];

  svg.append(
    svgEl('polygon', {
      points: [pTop, pRightTop, pRightBot, pBot, pLeftBot, pLeftTop].map(p => p.join(',')).join(' '),
      fill: '#091326',
      stroke: '#091326',
      'stroke-width': 6,
      'stroke-linejoin': 'round'
    })
  );

  // Tiện ích nội suy song tuyến để vẽ từng ô sticker của mỗi mặt
  const lerp = (a: Pt, bPt: Pt, t: number): Pt => [a[0] + (bPt[0] - a[0]) * t, a[1] + (bPt[1] - a[1]) * t];
  const quadPoint = (tl: Pt, tr: Pt, br: Pt, bl: Pt, uT: number, vT: number): Pt => {
    const top = lerp(tl, tr, uT);
    const bot = lerp(bl, br, uT);
    return lerp(top, bot, vT);
  };

  const drawFace = (tl: Pt, tr: Pt, br: Pt, bl: Pt, fill: string, shadeOpacity: number) => {
    const n = gridSize;
    const pad = 0.08;
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const u0 = (col + pad) / n;
        const u1 = (col + 1 - pad) / n;
        const v0 = (row + pad) / n;
        const v1 = (row + 1 - pad) / n;
        const pts = [
          quadPoint(tl, tr, br, bl, u0, v0),
          quadPoint(tl, tr, br, bl, u1, v0),
          quadPoint(tl, tr, br, bl, u1, v1),
          quadPoint(tl, tr, br, bl, u0, v1)
        ].map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
        svg.append(svgEl('polygon', {points: pts, fill, stroke: '#091326', 'stroke-width': 1.1, 'stroke-linejoin': 'round'}));
        if (shadeOpacity > 0) {
          svg.append(svgEl('polygon', {points: pts, fill: '#091326', opacity: shadeOpacity}));
        }
      }
    }
  };

  const center: Pt = [cx, cy];
  // Mặt U (trên)
  drawFace(pTop, pRightTop, center, pLeftTop, u, 0);
  // Mặt F (trái-trước)
  drawFace(pLeftTop, center, pBot, pLeftBot, f, 0.08);
  // Mặt R (phải-trước)
  drawFace(center, pRightTop, pRightBot, pBot, r, 0.2);

  // Ánh bóng highlight ở cạnh trên
  svg.append(
    svgEl('polyline', {
      points: `${pLeftTop[0].toFixed(1)},${pLeftTop[1].toFixed(1)} ${cx},${cy} ${pRightTop[0].toFixed(1)},${pRightTop[1].toFixed(1)}`,
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 1.2,
      opacity: '0.45'
    })
  );

  wrap.append(svg);

  // Dải 3 ô nhỏ cho 3 mặt khuất (D, L, B) để người chơi thấy đủ 6 màu của skin
  const backStrip = document.createElement('div');
  backStrip.className = 'shop-cube-back-colors';
  for (const hex of [d, l, b]) {
    const dot = document.createElement('span');
    dot.style.backgroundColor = hex;
    backStrip.append(dot);
  }
  wrap.append(backStrip);

  return wrap;
}

export function crateSvg(kind: 'core' | 'maglev' | 'quantum'): SVGSVGElement {
  const palette = {
    core: {body: '#38bdf8', bodyDark: '#0284c7', lid: '#7dd3fc', band: '#facc15', gem: '#fbbf24', wing: '#fef08a'},
    maglev: {body: '#c084fc', bodyDark: '#7e22ce', lid: '#e879f9', band: '#facc15', gem: '#fb923c', wing: '#fde047'},
    quantum: {body: '#fbbf24', bodyDark: '#d97706', lid: '#fef08a', band: '#f97316', gem: '#ef4444', wing: '#fef9c3'}
  }[kind];

  const svg = svgEl('svg', {
    viewBox: '0 0 140 120',
    width: 124,
    height: 106,
    class: `shop-crate-svg shop-crate-svg--${kind}`,
    'aria-hidden': 'true'
  });

  // Bóng đổ đáy
  svg.append(svgEl('ellipse', {cx: 70, cy: 108, rx: 46, ry: 8, fill: '#091326', opacity: '0.45'}));

  // Cánh bên trái & phải kiểu rương Arcade
  svg.append(
    svgEl('path', {
      d: 'M28 62 C8 54 6 72 16 78 C10 86 22 92 32 84 Z',
      fill: palette.wing,
      stroke: '#091326',
      'stroke-width': 3.5,
      'stroke-linejoin': 'round'
    }),
    svgEl('path', {
      d: 'M112 62 C132 54 134 72 124 78 C130 86 118 92 108 84 Z',
      fill: palette.wing,
      stroke: '#091326',
      'stroke-width': 3.5,
      'stroke-linejoin': 'round'
    })
  );

  // Thân rương
  svg.append(
    svgEl('rect', {
      x: 30, y: 48, width: 80, height: 54, rx: 10,
      fill: palette.body, stroke: '#091326', 'stroke-width': 4
    }),
    svgEl('rect', {
      x: 32, y: 78, width: 76, height: 22, rx: 6,
      fill: palette.bodyDark, opacity: '0.65'
    })
  );

  // Nắp rương
  svg.append(
    svgEl('path', {
      d: 'M26 52 L34 28 Q70 20 106 28 L114 52 Z',
      fill: palette.lid, stroke: '#091326', 'stroke-width': 4, 'stroke-linejoin': 'round'
    }),
    // Đai dọc giữa
    svgEl('rect', {
      x: 59, y: 26, width: 22, height: 76, rx: 3,
      fill: palette.band, stroke: '#091326', 'stroke-width': 3
    })
  );

  // Vương miện / huy hiệu trên nắp
  if (kind === 'quantum') {
    svg.append(
      svgEl('polygon', {
        points: '52,25 56,9 65,18 70,6 75,18 84,9 88,25',
        fill: '#fde047', stroke: '#091326', 'stroke-width': 3.5, 'stroke-linejoin': 'round'
      })
    );
  } else if (kind === 'maglev') {
    svg.append(
      svgEl('polygon', {
        points: '72,7 59,23 68,23 64,34 81,18 71,18',
        fill: '#38bdf8', stroke: '#091326', 'stroke-width': 3, 'stroke-linejoin': 'round'
      })
    );
  } else {
    svg.append(
      svgEl('polygon', {
        points: '58,24 62,13 70,19 78,13 82,24',
        fill: '#fde047', stroke: '#091326', 'stroke-width': 3, 'stroke-linejoin': 'round'
      })
    );
  }

  // Khóa huy hiệu ngôi sao ở chính giữa
  svg.append(
    svgEl('polygon', {
      points: '70,50 86,59 86,77 70,86 54,77 54,59',
      fill: palette.band, stroke: '#091326', 'stroke-width': 3.5, 'stroke-linejoin': 'round'
    }),
    svgEl('polygon', {
      points: '70,57 73,64 81,64.8 75,69.8 76.8,77.5 70,73.5 63.2,77.5 65,69.8 59,64.8 67,64',
      fill: palette.gem, stroke: '#091326', 'stroke-width': 2, 'stroke-linejoin': 'round'
    })
  );

  return svg;
}

export function utilitySvg(id: string): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 96 84',
    width: 82,
    height: 72,
    class: 'shop-utility-svg',
    'aria-hidden': 'true'
  });

  if (id.includes('sound')) {
    svg.append(
      svgEl('path', {
        d: 'M20 32 H34 L52 16 V68 L34 52 H20 Z',
        fill: '#c084fc', stroke: '#091326', 'stroke-width': 4, 'stroke-linejoin': 'round'
      }),
      svgEl('path', {d: 'M61 28 C69 35 69 49 61 56', fill: 'none', stroke: '#fde047', 'stroke-width': 5, 'stroke-linecap': 'round'}),
      svgEl('path', {d: 'M71 20 C83 32 83 52 71 64', fill: 'none', stroke: '#e879f9', 'stroke-width': 5, 'stroke-linecap': 'round'})
    );
  } else if (id.includes('trail')) {
    const isGold = id.includes('gold');
    const c1 = isGold ? '#fde047' : '#e879f9';
    const c2 = isGold ? '#f59e0b' : '#9333ea';
    svg.append(
      svgEl('path', {
        d: 'M14 66 Q38 40 76 18',
        fill: 'none', stroke: c2, 'stroke-width': 12, 'stroke-linecap': 'round', opacity: '0.55'
      }),
      svgEl('path', {
        d: 'M18 62 Q42 38 76 18',
        fill: 'none', stroke: c1, 'stroke-width': 6, 'stroke-linecap': 'round'
      }),
      svgEl('polygon', {
        points: '76,10 80,19 90,21 82,27 84,37 76,32 68,37 70,27 62,21 72,19',
        fill: c1, stroke: '#091326', 'stroke-width': 3, 'stroke-linejoin': 'round'
      })
    );
  } else {
    // Khung tên / nameplate
    const is30 = id.includes('30d');
    svg.append(
      svgEl('rect', {
        x: 10, y: 20, width: 76, height: 44, rx: 10,
        fill: is30 ? '#fbbf24' : '#38bdf8', stroke: '#091326', 'stroke-width': 4
      }),
      svgEl('rect', {
        x: 18, y: 28, width: 60, height: 28, rx: 6,
        fill: '#0f2557', stroke: '#091326', 'stroke-width': 2.5
      }),
      svgEl('rect', {x: 26, y: 38, width: 44, height: 8, rx: 4, fill: is30 ? '#fef08a' : '#7dd3fc'})
    );
  }
  return svg;
}

/** Icon bút chì nhỏ gọn cho nút đặt/đổi tên skin trên tiêu đề thẻ. */
export function editPencilIcon(): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 16 16',
    width: 13,
    height: 13,
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round'
  });
  svg.append(svgEl('path', {d: 'M11.5 2.5a1.414 1.414 0 0 1 2 2L5.25 12.75 2 13.5l.75-3.25Z'}));
  return svg;
}
