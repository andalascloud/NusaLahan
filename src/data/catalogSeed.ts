import type {
  Cluster,
  CustomLayer,
  Developer,
  HouseType,
  LngLatPoint,
  Lot,
  LotOrientation,
  LotStatus,
  Project,
} from '../types/domain';
import { getCentroid, polygonAreaSqm } from '../lib/formatters';

export const IMG_MASTERPLAN = '/src/assets/images/nusalagan_masterplan_aerial_1797930197486.jpg';
export const IMG_KIRANA = '/src/assets/images/house_type_kirana_1797930197142.jpg';
export const IMG_ARUNIKA = '/src/assets/images/house_type_arunika_1797930197419.jpg';
export const IMG_MAHIKA = '/src/assets/images/house_type_mahika_1797930197288.jpg';
export const IMG_INTERIOR = '/src/assets/images/interior_living_daylight_1797930194679.jpg';

function rectPolygon(
  baseLng: number,
  baseLat: number,
  offsetXMeters: number,
  offsetYMeters: number,
  widthMeters: number,
  depthMeters: number,
): LngLatPoint[] {
  const mPerLat = 111132.92;
  const mPerLng = 111412.84 * Math.cos((baseLat * Math.PI) / 180);
  const x0 = baseLng + offsetXMeters / mPerLng;
  const x1 = baseLng + (offsetXMeters + widthMeters) / mPerLng;
  const y0 = baseLat + offsetYMeters / mPerLat;
  const y1 = baseLat + (offsetYMeters + depthMeters) / mPerLat;
  const r = (v: number) => Number(v.toFixed(6));
  return [
    { lng: r(x0), lat: r(y0) },
    { lng: r(x1), lat: r(y0) },
    { lng: r(x1), lat: r(y1) },
    { lng: r(x0), lat: r(y1) },
  ];
}

function lineMeters(
  baseLng: number,
  baseLat: number,
  points: [number, number][],
): LngLatPoint[] {
  const mPerLat = 111132.92;
  const mPerLng = 111412.84 * Math.cos((baseLat * Math.PI) / 180);
  return points.map(([x, y]) => ({
    lng: Number((baseLng + x / mPerLng).toFixed(6)),
    lat: Number((baseLat + y / mPerLat).toFixed(6)),
  }));
}

export const INITIAL_DEVELOPERS: Developer[] = [
  {
    id: 'dev-nusaland-sentul',
    name: 'PT NusaLahan Graha Sentul',
    contactPerson: 'Budi Santoso',
    whatsapp: '6281234567801',
    phone: '021-87965401',
    email: 'sentul@nusalahan.id',
    website: 'https://nusalahan.id',
    officeAddress: 'Marketing Gallery Sentul Asri, Jl. Boulevard Sentul Raya KM 4, Babakan Madang, Bogor',
    officeHours: 'Senin - Minggu, 09.00 - 17.00 WIB',
    officeLat: -6.5653,
    officeLng: 106.8535,
  },
  {
    id: 'dev-parahyangan-hunian',
    name: 'PT Parahyangan Hunian Lestari',
    contactPerson: 'Rina Wijaya',
    whatsapp: '6281234567802',
    phone: '022-2508912',
    email: 'bandung@nusalahan.id',
    website: 'https://nusalahan.id',
    officeAddress: 'Galeri Pemasaran Dago Atas, Jl. Ir. H. Juanda Utara No. 88, Cimenyan, Bandung',
    officeHours: 'Senin - Sabtu, 08.30 - 17.00 WIB',
    officeLat: -6.8629,
    officeLng: 107.6232,
  },
  {
    id: 'dev-mataram-karya',
    name: 'PT Mataram Karya Properti',
    contactPerson: 'Hendra Pratama',
    whatsapp: '6281234567803',
    phone: '0274-558210',
    email: 'jogja@nusalahan.id',
    website: 'https://nusalahan.id',
    officeAddress: 'Kantor Pemasaran Sleman Courtyard, Jl. Palagan Tentara Pelajar KM 9, Ngaglik, Sleman',
    officeHours: 'Senin - Minggu, 09.00 - 16.30 WIB',
    officeLat: -7.7166,
    officeLng: 110.3811,
  },
];

export const INITIAL_PROJECTS: Project[] = [
  {
    id: 'proj-sentul-asri',
    developerId: 'dev-nusaland-sentul',
    name: 'Sentul Asri Park',
    city: 'Bogor',
    address: 'Jl. Boulevard Sentul Raya KM 4, Babakan Madang, Kab. Bogor',
    description:
      'Kawasan hunian tropis modern seluas 18 hektar di kaki perbukitan Sentul dengan 40% ruang terbuka hijau, jaringan kabel bawah tanah, dan akses 8 menit menuju gerbang tol.',
    centerLng: 106.8548,
    centerLat: -6.5642,
    defaultZoom: 17.2,
    heroImage: IMG_MASTERPLAN,
    highlights: [
      'Akses 8 menit ke Tol Sentul Selatan',
      '40% ruang terbuka hijau & jalur lari',
      'Clubhouse, kolam renang, & coworking',
      'Utilitas kabel bawah tanah penuh',
    ],
  },
  {
    id: 'proj-dago-veranda',
    developerId: 'dev-parahyangan-hunian',
    name: 'Dago Veranda Residence',
    city: 'Bandung',
    address: 'Jl. Ir. H. Juanda Utara No. 88, Cimenyan, Bandung',
    description:
      'Hunian perbukitan kontemporer berudara sejuk dengan orientasi cahaya alami maksimal, sistem pemanenan air hujan, dan arsitektur kayu jati berpadu batu alam.',
    centerLng: 107.6245,
    centerLat: -6.8638,
    defaultZoom: 17.2,
    heroImage: IMG_MAHIKA,
    highlights: [
      'Ketinggian 820 mdpl dengan udara sejuk',
      'Dekat pusat pendidikan & kafe Dago Atas',
      'Smart home doorlock & CCTV kawasan',
      'Desain tropis hemat energi',
    ],
  },
  {
    id: 'proj-sleman-courtyard',
    developerId: 'dev-mataram-karya',
    name: 'Sleman Courtyard Homes',
    city: 'Yogyakarta',
    address: 'Jl. Palagan Tentara Pelajar KM 9, Ngaglik, Sleman',
    description:
      'Cluster paviliun satu dan dua lantai bernuansa tenang di koridor utara Yogyakarta dengan taman privat di setiap unit dan akses mudah ke kampus serta pusat kota.',
    centerLng: 110.3822,
    centerLat: -7.7176,
    defaultZoom: 17.3,
    heroImage: IMG_ARUNIKA,
    highlights: [
      '12 menit menuju Kampus UGM',
      'Konsep inner courtyard di tiap hunian',
      'One-gate system & keamanan 24 jam',
      'Lingkungan rendah kepadatan',
    ],
  },
];

export const INITIAL_CLUSTERS: Cluster[] = [
  {
    id: 'cls-sentul-sage',
    projectId: 'proj-sentul-asri',
    name: 'Cluster Sage Grove',
    code: 'SG',
    description: 'Cluster utama berhadapan langsung dengan taman linier dan clubhouse.',
    centerLng: 106.8543,
    centerLat: -6.5641,
    defaultZoom: 17.6,
    boundaryPoints: rectPolygon(106.8548, -6.5642, -135, -75, 130, 150),
  },
  {
    id: 'cls-sentul-teak',
    projectId: 'proj-sentul-asri',
    name: 'Cluster Teak Terrace',
    code: 'TT',
    description: 'Deretan kavling sudut dan premium dengan akses jalur pedestrian hijau.',
    centerLng: 106.8555,
    centerLat: -6.5641,
    defaultZoom: 17.6,
    boundaryPoints: rectPolygon(106.8548, -6.5642, 18, -75, 125, 150),
  },
  {
    id: 'cls-dago-pine',
    projectId: 'proj-dago-veranda',
    name: 'Cluster Pine Ridge',
    code: 'PR',
    description: 'Kavling menghadap lembah pinus dengan kontur berundak yang tertata.',
    centerLng: 107.6245,
    centerLat: -6.8638,
    defaultZoom: 17.6,
    boundaryPoints: rectPolygon(107.6245, -6.8638, -110, -70, 220, 140),
  },
  {
    id: 'cls-sleman-atrium',
    projectId: 'proj-sleman-courtyard',
    name: 'Cluster Atrium Utara',
    code: 'AU',
    description: 'Hunian paviliun kompak dengan halaman tengah hijau dan carport luas.',
    centerLng: 110.3822,
    centerLat: -7.7176,
    defaultZoom: 17.6,
    boundaryPoints: rectPolygon(110.3822, -7.7176, -110, -70, 220, 140),
  },
];

export const INITIAL_HOUSE_TYPES: HouseType[] = [
  {
    id: 'ht-arunika-68',
    projectId: 'proj-sentul-asri',
    name: 'Arunika 68',
    code: 'LB68/LT90',
    buildingArea: 68,
    landArea: 90,
    bedrooms: 2,
    bathrooms: 2,
    floors: 1,
    carport: 1,
    electricityVa: 2200,
    basePrice: 1_180_000_000,
    imageUrl: IMG_ARUNIKA,
    tagline: 'Paviliun satu lantai dengan bukaan kaca penuh ke taman depan.',
    description:
      'Dirancang untuk pasangan muda dan keluarga kecil yang mengutamakan sirkulasi udara silang serta ruang keluarga menyatu dengan halaman.',
    roofSpec: 'Rangka baja ringan, atap zincalume insulasi termal',
    wallSpec: 'Bata ringan plester aci, cat eksterior weather shield',
    floorSpec: 'Granite tile 60×60 matte natural stone tone',
  },
  {
    id: 'ht-kirana-108',
    projectId: 'proj-sentul-asri',
    name: 'Kirana 108',
    code: 'LB108/LT120',
    buildingArea: 108,
    landArea: 120,
    bedrooms: 3,
    bathrooms: 3,
    floors: 2,
    carport: 2,
    electricityVa: 3500,
    basePrice: 1_850_000_000,
    imageUrl: IMG_KIRANA,
    tagline: 'Fasad kisi kayu jati dua lantai dengan ruang kerja menghadap taman.',
    description:
      'Rumah keluarga dua lantai dengan void ruang tengah setinggi 5,6 meter, dapur kering & basah terpisah, serta kamar tidur utama dengan balkon pribadi.',
    roofSpec: 'Rangka baja ringan, genteng beton flat slate',
    wallSpec: 'Bata ringan, aksen kisi kayu jati solid finishing doff',
    floorSpec: 'Homogeneous tile 80×80 & SPC oak pada kamar tidur',
  },
  {
    id: 'ht-mahika-156',
    projectId: 'proj-sentul-asri',
    name: 'Mahika 156',
    code: 'LB156/LT160',
    buildingArea: 156,
    landArea: 160,
    bedrooms: 4,
    bathrooms: 4,
    floors: 2,
    carport: 2,
    electricityVa: 4400,
    basePrice: 2_690_000_000,
    imageUrl: IMG_MAHIKA,
    tagline: 'Unit sudut berbatu alam dengan balkon kantilever dan taman samping.',
    description:
      'Tipe unggulan sudut (hoek) lengkap dengan ruang tamu luas, kamar asisten rumah tangga, area teras samping siap kolam rendam, dan balkon kaca panoramik.',
    roofSpec: 'Dak beton waterproofing & overstek insulasi aluminium',
    wallSpec: 'Cladding batu kapur alam berpadu plaster halus putih',
    floorSpec: 'Marmer lokal pilihan ruang utama & engineered wood lantai 2',
  },
  {
    id: 'ht-dago-veranda-132',
    projectId: 'proj-dago-veranda',
    name: 'Veranda 132',
    code: 'LB132/LT140',
    buildingArea: 132,
    landArea: 140,
    bedrooms: 3,
    bathrooms: 3,
    floors: 2,
    carport: 2,
    electricityVa: 3500,
    basePrice: 2_240_000_000,
    imageUrl: IMG_MAHIKA,
    tagline: 'Balkon menghadap perbukitan pinus dengan pencahayaan utara optimal.',
    description:
      'Menghadirkan pengalaman tinggal tenang di Bandung Utara dengan teras belakang lapang dan ruang makan terbuka menghadap taman.',
    roofSpec: 'Rangka baja ringan & atap shingle bitumen',
    wallSpec: 'Bata merah plester, aksen batu andesit natural',
    floorSpec: 'Terrazzo matte & lantai kayu olahan kamar utama',
  },
  {
    id: 'ht-sleman-atrium-84',
    projectId: 'proj-sleman-courtyard',
    name: 'Atrium 84',
    code: 'LB84/LT112',
    buildingArea: 84,
    landArea: 112,
    bedrooms: 3,
    bathrooms: 2,
    floors: 1,
    carport: 2,
    electricityVa: 2200,
    basePrice: 1_090_000_000,
    imageUrl: IMG_ARUNIKA,
    tagline: 'Tata ruang satu lantai dengan halaman tengah pribadi yang teduh.',
    description:
      'Cocok sebagai hunian pensiun maupun keluarga muda di Yogyakarta, seluruh kamar memiliki bukaan langsung ke inner courtyard.',
    roofSpec: 'Rangka baja ringan dengan plafon tinggi 3,8 meter',
    wallSpec: 'Bata ringan cat eksterior mineral tone',
    floorSpec: 'Granite tile abu hangat 60×60 matte',
  },
];

function buildGridLots(params: {
  projectId: string;
  clusterId: string;
  block: string;
  baseLng: number;
  baseLat: number;
  startX: number;
  startY: number;
  cols: number;
  rows: number;
  lotW: number;
  lotD: number;
  gapX: number;
  gapY: number;
  orientations: LotOrientation[];
  typeCycle: HouseType[];
  statuses: LotStatus[];
  salesNames: string[];
}): Lot[] {
  const lots: Lot[] = [];
  let idx = 0;
  for (let r = 0; r < params.rows; r += 1) {
    for (let c = 0; c < params.cols; c += 1) {
      idx += 1;
      const num = String(idx).padStart(2, '0');
      const ox = params.startX + c * (params.lotW + params.gapX);
      const oy = params.startY + r * (params.lotD + params.gapY);
      const polygonPoints = rectPolygon(params.baseLng, params.baseLat, ox, oy, params.lotW, params.lotD);
      const centroid = getCentroid(polygonPoints);
      const houseType = params.typeCycle[(r + c) % params.typeCycle.length];
      const computedArea = polygonAreaSqm(polygonPoints);
      const landArea = Math.max(houseType.landArea, Math.round(computedArea / 5) * 5);
      const cornerPremium = c === 0 || c === params.cols - 1 ? 1.08 : 1.0;
      const price = Math.round((houseType.basePrice * cornerPremium) / 5_000_000) * 5_000_000;
      const status = params.statuses[(idx - 1) % params.statuses.length];
      const orientation = params.orientations[r % params.orientations.length];
      lots.push({
        id: `lot-${params.clusterId.replace('cls-', '')}-${params.block.toLowerCase()}${num}`,
        projectId: params.projectId,
        clusterId: params.clusterId,
        houseTypeId: houseType.id,
        block: params.block,
        unitNumber: num,
        code: `${params.block}-${num}`,
        landArea,
        buildingArea: houseType.buildingArea,
        orientation,
        price,
        status,
        notes:
          c === 0 || c === params.cols - 1
            ? 'Posisi sudut dekat taman pedestrian kawasan.'
            : 'Hadap jalan utama cluster dengan lebar ROW 8 meter.',
        polygonPoints,
        centroidLng: centroid.lng,
        centroidLat: centroid.lat,
        activeBookingId: null,
        assignedSalesName: params.salesNames[(idx - 1) % params.salesNames.length],
      });
    }
  }
  return lots;
}

const [htArunika, htKirana, htMahika, htVeranda, htAtrium] = INITIAL_HOUSE_TYPES;

export const INITIAL_LOTS: Lot[] = [
  // Sentul Asri — Cluster Sage Grove (Block A & B, 16 lots)
  ...buildGridLots({
    projectId: 'proj-sentul-asri',
    clusterId: 'cls-sentul-sage',
    block: 'A',
    baseLng: 106.8548,
    baseLat: -6.5642,
    startX: -120,
    startY: 16,
    cols: 5,
    rows: 2,
    lotW: 19,
    lotD: 22,
    gapX: 2.5,
    gapY: 12,
    orientations: ['Selatan', 'Utara'],
    typeCycle: [htArunika, htKirana, htArunika, htKirana, htMahika],
    statuses: ['available', 'available', 'sold', 'booked', 'available', 'sold', 'available', 'available', 'reserved', 'available'],
    salesNames: ['Raka Pratama', 'Nadia Kusuma', 'Bima Santoso'],
  }),
  ...buildGridLots({
    projectId: 'proj-sentul-asri',
    clusterId: 'cls-sentul-sage',
    block: 'B',
    baseLng: 106.8548,
    baseLat: -6.5642,
    startX: -120,
    startY: -62,
    cols: 5,
    rows: 2,
    lotW: 19,
    lotD: 22,
    gapX: 2.5,
    gapY: 12,
    orientations: ['Utara', 'Selatan'],
    typeCycle: [htKirana, htArunika, htKirana, htArunika, htKirana],
    statuses: ['sold', 'available', 'available', 'booked', 'available', 'available', 'sold', 'booked', 'available', 'sold'],
    salesNames: ['Nadia Kusuma', 'Raka Pratama', 'Sinta Dewi'],
  }),
  // Sentul Asri — Cluster Teak Terrace (Block C, 12 lots)
  ...buildGridLots({
    projectId: 'proj-sentul-asri',
    clusterId: 'cls-sentul-teak',
    block: 'C',
    baseLng: 106.8548,
    baseLat: -6.5642,
    startX: 28,
    startY: -60,
    cols: 4,
    rows: 3,
    lotW: 22,
    lotD: 24,
    gapX: 3,
    gapY: 16,
    orientations: ['Timur', 'Barat', 'Selatan'],
    typeCycle: [htMahika, htKirana, htMahika, htKirana],
    statuses: ['available', 'available', 'booked', 'sold', 'available', 'reserved', 'available', 'available', 'sold', 'available', 'booked', 'available'],
    salesNames: ['Raka Pratama', 'Sinta Dewi', 'Bima Santoso'],
  }),
  // Dago Veranda (Block D, 8 lots)
  ...buildGridLots({
    projectId: 'proj-dago-veranda',
    clusterId: 'cls-dago-pine',
    block: 'D',
    baseLng: 107.6245,
    baseLat: -6.8638,
    startX: -85,
    startY: -45,
    cols: 4,
    rows: 2,
    lotW: 28,
    lotD: 26,
    gapX: 6,
    gapY: 22,
    orientations: ['Utara', 'Selatan'],
    typeCycle: [htVeranda, htVeranda],
    statuses: ['available', 'sold', 'available', 'booked', 'available', 'available', 'reserved', 'sold'],
    salesNames: ['Dinda Larasati', 'Raka Pratama'],
  }),
  // Sleman Courtyard (Block E, 8 lots)
  ...buildGridLots({
    projectId: 'proj-sleman-courtyard',
    clusterId: 'cls-sleman-atrium',
    block: 'E',
    baseLng: 110.3822,
    baseLat: -7.7176,
    startX: -85,
    startY: -45,
    cols: 4,
    rows: 2,
    lotW: 26,
    lotD: 24,
    gapX: 6,
    gapY: 22,
    orientations: ['Timur', 'Barat'],
    typeCycle: [htAtrium, htAtrium],
    statuses: ['available', 'available', 'booked', 'available', 'sold', 'available', 'available', 'booked'],
    salesNames: ['Fajar Nugroho', 'Sinta Dewi'],
  }),
];

export const INITIAL_CUSTOM_LAYERS: CustomLayer[] = [
  // ---------- SENTUL ASRI PARK ----------
  {
    id: 'layer-sentul-green',
    projectId: 'proj-sentul-asri',
    name: 'Ruang Terbuka Hijau & Taman',
    sourceType: 'manual',
    category: 'landuse',
    color: '#CBE4B5',
    fillOpacity: 0.9,
    lineWidth: 1,
    visible: true,
    zIndex: 1,
    featureCount: 6,
    createdBy: 'system',
    features: [
      {
        id: 'land-estate-zone',
        geometryType: 'Polygon',
        name: 'Zona Residensial Sentul Asri',
        kind: 'residential',
        coords: rectPolygon(106.8548, -6.5642, -165, -105, 340, 215),
      },
      {
        id: 'park-linear',
        geometryType: 'Polygon',
        name: 'Taman Linier Sentul',
        kind: 'park',
        coords: rectPolygon(106.8548, -6.5642, -130, -8, 124, 18),
      },
      {
        id: 'park-east-corner',
        geometryType: 'Polygon',
        name: 'Jogging Track & Kebun Komunal',
        kind: 'park',
        coords: rectPolygon(106.8548, -6.5642, 26, 56, 114, 30),
      },
      {
        id: 'park-north-woods',
        geometryType: 'Polygon',
        name: 'Hutan Kota Utara',
        kind: 'forest',
        coords: rectPolygon(106.8548, -6.5642, -195, 118, 390, 95),
      },
      {
        id: 'park-west-buffer',
        geometryType: 'Polygon',
        name: 'Sabuk Hijau Barat',
        kind: 'park',
        coords: rectPolygon(106.8548, -6.5642, -265, -100, 82, 210),
      },
      {
        id: 'park-south-plaza',
        geometryType: 'Polygon',
        name: 'Taman Gerbang Selatan',
        kind: 'park',
        coords: rectPolygon(106.8548, -6.5642, -145, -142, 130, 26),
      },
    ],
  },
  {
    id: 'layer-sentul-water',
    projectId: 'proj-sentul-asri',
    name: 'Kolam Retensi & Aliran Sungai',
    sourceType: 'manual',
    category: 'water',
    color: '#A9D3DF',
    fillOpacity: 0.95,
    lineWidth: 2,
    visible: true,
    zIndex: 2,
    featureCount: 2,
    createdBy: 'system',
    features: [
      {
        id: 'water-pond',
        geometryType: 'Polygon',
        name: 'Kolam Retensi Ekologi',
        kind: 'water',
        coords: rectPolygon(106.8548, -6.5642, -62, -6, 36, 12),
      },
      {
        id: 'water-river',
        geometryType: 'LineString',
        name: 'Sungai Cikeas Kecil',
        kind: 'river',
        coords: lineMeters(106.8548, -6.5642, [[-290, 128], [-160, 118], [-40, 125], [90, 116], [230, 132]]),
      },
    ],
  },
  {
    id: 'layer-sentul-roads',
    projectId: 'proj-sentul-asri',
    name: 'Jaringan Jalan OSM Bright',
    sourceType: 'manual',
    category: 'road',
    color: '#FFFFFF',
    fillOpacity: 0.95,
    lineWidth: 6,
    visible: true,
    zIndex: 3,
    featureCount: 8,
    createdBy: 'system',
    features: [
      {
        id: 'rd-arterial-south',
        geometryType: 'LineString',
        name: 'Jl. Boulevard Sentul Raya',
        kind: 'primary',
        coords: lineMeters(106.8548, -6.5642, [[-310, -108], [320, -108]]),
      },
      {
        id: 'rd-collector-east',
        geometryType: 'LineString',
        name: 'Jl. Akses Timur Sentul',
        kind: 'secondary',
        coords: lineMeters(106.8548, -6.5642, [[165, -180], [165, 195]]),
      },
      {
        id: 'rd-main-ns',
        geometryType: 'LineString',
        name: 'Boulevard Sentul Asri (ROW 14m)',
        kind: 'secondary',
        coords: lineMeters(106.8548, -6.5642, [[6, -108], [6, 98]]),
      },
      {
        id: 'rd-west-ew',
        geometryType: 'LineString',
        name: 'Jl. Sage Raya (ROW 10m)',
        kind: 'residential',
        coords: lineMeters(106.8548, -6.5642, [[-155, 2], [6, 2]]),
      },
      {
        id: 'rd-west-north',
        geometryType: 'LineString',
        name: 'Jl. Sage Utara (ROW 8m)',
        kind: 'residential',
        coords: lineMeters(106.8548, -6.5642, [[-140, 44], [6, 44]]),
      },
      {
        id: 'rd-west-south',
        geometryType: 'LineString',
        name: 'Jl. Sage Selatan (ROW 8m)',
        kind: 'residential',
        coords: lineMeters(106.8548, -6.5642, [[-140, -34], [6, -34]]),
      },
      {
        id: 'rd-east-north',
        geometryType: 'LineString',
        name: 'Jl. Teak Utara (ROW 8m)',
        kind: 'residential',
        coords: lineMeters(106.8548, -6.5642, [[6, 12], [165, 12]]),
      },
      {
        id: 'rd-east-south',
        geometryType: 'LineString',
        name: 'Jl. Teak Selatan (ROW 8m)',
        kind: 'residential',
        coords: lineMeters(106.8548, -6.5642, [[6, -28], [165, -28]]),
      },
    ],
  },
  {
    id: 'layer-sentul-surround-bld',
    projectId: 'proj-sentul-asri',
    name: 'Bangunan Sekitar (Konteks OSM)',
    sourceType: 'manual',
    category: 'building',
    color: '#DFD9CE',
    fillOpacity: 0.95,
    lineWidth: 1,
    visible: true,
    zIndex: 4,
    featureCount: 8,
    createdBy: 'system',
    features: [
      { id: 'sb-1', geometryType: 'Polygon', name: 'Ruko Sentul Plaza 1', kind: 'commercial', coords: rectPolygon(106.8548, -6.5642, 24, -148, 34, 24) },
      { id: 'sb-2', geometryType: 'Polygon', name: 'Ruko Sentul Plaza 2', kind: 'commercial', coords: rectPolygon(106.8548, -6.5642, 66, -148, 34, 24) },
      { id: 'sb-3', geometryType: 'Polygon', name: 'Minimarket & Kafe', kind: 'retail', coords: rectPolygon(106.8548, -6.5642, 108, -148, 40, 26) },
      { id: 'sb-4', geometryType: 'Polygon', name: 'Rumah Sekitar Timur 1', kind: 'residential', coords: rectPolygon(106.8548, -6.5642, 184, -46, 26, 22) },
      { id: 'sb-5', geometryType: 'Polygon', name: 'Rumah Sekitar Timur 2', kind: 'residential', coords: rectPolygon(106.8548, -6.5642, 184, -14, 28, 24) },
      { id: 'sb-6', geometryType: 'Polygon', name: 'Rumah Sekitar Timur 3', kind: 'residential', coords: rectPolygon(106.8548, -6.5642, 184, 22, 26, 26) },
      { id: 'sb-7', geometryType: 'Polygon', name: 'Sekolah Alam Sentul', kind: 'school', coords: rectPolygon(106.8548, -6.5642, -238, -76, 42, 34) },
      { id: 'sb-8', geometryType: 'Polygon', name: 'Masjid Al-Asri', kind: 'mosque', coords: rectPolygon(106.8548, -6.5642, -232, 12, 30, 28) },
    ],
  },
  {
    id: 'layer-sentul-facilities',
    projectId: 'proj-sentul-asri',
    name: 'Fasilitas Umum & Clubhouse',
    sourceType: 'manual',
    category: 'facility',
    color: '#B45309',
    fillOpacity: 0.3,
    lineWidth: 2,
    visible: true,
    zIndex: 5,
    featureCount: 2,
    createdBy: 'system',
    features: [
      {
        id: 'fac-clubhouse',
        geometryType: 'Polygon',
        name: 'Clubhouse & Kolam Renang',
        kind: 'clubhouse',
        coords: rectPolygon(106.8548, -6.5642, -8, 56, 28, 26),
      },
      {
        id: 'fac-gate',
        geometryType: 'Point',
        name: 'Gerbang Utama & Pos Keamanan',
        kind: 'gate',
        coords: lineMeters(106.8548, -6.5642, [[6, -100]]),
      },
    ],
  },
  // ---------- DAGO VERANDA RESIDENCE ----------
  {
    id: 'layer-dago-green',
    projectId: 'proj-dago-veranda',
    name: 'Lembah Pinus & Taman Dago',
    sourceType: 'manual',
    category: 'landuse',
    color: '#CBE4B5',
    fillOpacity: 0.9,
    lineWidth: 1,
    visible: true,
    zIndex: 1,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'dago-zone', geometryType: 'Polygon', name: 'Kawasan Dago Veranda', kind: 'residential', coords: rectPolygon(107.6245, -6.8638, -145, -90, 290, 185) },
      { id: 'dago-park', geometryType: 'Polygon', name: 'Taman Pandang Lembah', kind: 'park', coords: rectPolygon(107.6245, -6.8638, -88, -16, 175, 16) },
      { id: 'dago-pine-n', geometryType: 'Polygon', name: 'Hutan Pinus Utara', kind: 'forest', coords: rectPolygon(107.6245, -6.8638, -195, 102, 390, 75) },
      { id: 'dago-pine-w', geometryType: 'Polygon', name: 'Lereng Hijau Barat', kind: 'forest', coords: rectPolygon(107.6245, -6.8638, -225, -80, 70, 170) },
    ],
  },
  {
    id: 'layer-dago-water',
    projectId: 'proj-dago-veranda',
    name: 'Aliran Sungai Dago',
    sourceType: 'manual',
    category: 'water',
    color: '#A9D3DF',
    fillOpacity: 0.95,
    lineWidth: 2,
    visible: true,
    zIndex: 2,
    featureCount: 1,
    createdBy: 'system',
    features: [
      { id: 'dago-river', geometryType: 'LineString', name: 'Aliran Cikapundung Kecil', kind: 'river', coords: lineMeters(107.6245, -6.8638, [[-230, 106], [-70, 98], [75, 110], [210, 96]]) },
    ],
  },
  {
    id: 'layer-dago-roads',
    projectId: 'proj-dago-veranda',
    name: 'Jaringan Jalan Dago Veranda',
    sourceType: 'manual',
    category: 'road',
    color: '#FFFFFF',
    fillOpacity: 0.95,
    lineWidth: 6,
    visible: true,
    zIndex: 3,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'dago-rd-main', geometryType: 'LineString', name: 'Jl. Ir. H. Juanda Utara', kind: 'primary', coords: lineMeters(107.6245, -6.8638, [[-240, -96], [240, -96]]) },
      { id: 'dago-rd-access', geometryType: 'LineString', name: 'Akses Pine Ridge', kind: 'secondary', coords: lineMeters(107.6245, -6.8638, [[-110, -96], [-110, 72]]) },
      { id: 'dago-rd-1', geometryType: 'LineString', name: 'Jl. Veranda Utama', kind: 'residential', coords: lineMeters(107.6245, -6.8638, [[-110, -8], [130, -8]]) },
      { id: 'dago-rd-2', geometryType: 'LineString', name: 'Jl. Veranda Utara', kind: 'residential', coords: lineMeters(107.6245, -6.8638, [[-110, 56], [130, 56]]) },
    ],
  },
  {
    id: 'layer-dago-bld',
    projectId: 'proj-dago-veranda',
    name: 'Bangunan Sekitar Dago',
    sourceType: 'manual',
    category: 'building',
    color: '#DFD9CE',
    fillOpacity: 0.95,
    lineWidth: 1,
    visible: true,
    zIndex: 4,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'dg-b1', geometryType: 'Polygon', name: 'Villa Dago 1', kind: 'residential', coords: rectPolygon(107.6245, -6.8638, 165, -45, 32, 26) },
      { id: 'dg-b2', geometryType: 'Polygon', name: 'Villa Dago 2', kind: 'residential', coords: rectPolygon(107.6245, -6.8638, 165, 10, 34, 24) },
      { id: 'dg-b3', geometryType: 'Polygon', name: 'Kafe Lembah Pinus', kind: 'commercial', coords: rectPolygon(107.6245, -6.8638, -80, -135, 42, 24) },
      { id: 'dg-b4', geometryType: 'Polygon', name: 'Galeri Marketing Dago', kind: 'commercial', coords: rectPolygon(107.6245, -6.8638, 15, -135, 38, 22) },
    ],
  },
  // ---------- SLEMAN COURTYARD HOMES ----------
  {
    id: 'layer-sleman-green',
    projectId: 'proj-sleman-courtyard',
    name: 'Taman & Area Hijau Sleman',
    sourceType: 'manual',
    category: 'landuse',
    color: '#CBE4B5',
    fillOpacity: 0.9,
    lineWidth: 1,
    visible: true,
    zIndex: 1,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'sl-zone', geometryType: 'Polygon', name: 'Kawasan Sleman Courtyard', kind: 'residential', coords: rectPolygon(110.3822, -7.7176, -145, -90, 290, 185) },
      { id: 'sleman-park', geometryType: 'Polygon', name: 'Inner Park Bersama', kind: 'park', coords: rectPolygon(110.3822, -7.7176, -88, -18, 170, 14) },
      { id: 'sl-field-e', geometryType: 'Polygon', name: 'Area Persawahan Timur', kind: 'park', coords: rectPolygon(110.3822, -7.7176, 158, -75, 95, 165) },
      { id: 'sl-field-n', geometryType: 'Polygon', name: 'Kebun Komunal Utara', kind: 'park', coords: rectPolygon(110.3822, -7.7176, -120, 102, 240, 55) },
    ],
  },
  {
    id: 'layer-sleman-roads',
    projectId: 'proj-sleman-courtyard',
    name: 'Jaringan Jalan Sleman',
    sourceType: 'manual',
    category: 'road',
    color: '#FFFFFF',
    fillOpacity: 0.95,
    lineWidth: 6,
    visible: true,
    zIndex: 3,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'sl-rd-palagan', geometryType: 'LineString', name: 'Jl. Palagan Tentara Pelajar', kind: 'primary', coords: lineMeters(110.3822, -7.7176, [[-230, -96], [230, -96]]) },
      { id: 'sl-rd-entry', geometryType: 'LineString', name: 'Jl. Atrium Gerbang', kind: 'secondary', coords: lineMeters(110.3822, -7.7176, [[-105, -96], [-105, 68]]) },
      { id: 'sleman-rd-1', geometryType: 'LineString', name: 'Jl. Atrium Tengah', kind: 'residential', coords: lineMeters(110.3822, -7.7176, [[-105, -10], [130, -10]]) },
      { id: 'sl-rd-2', geometryType: 'LineString', name: 'Jl. Atrium Utara', kind: 'residential', coords: lineMeters(110.3822, -7.7176, [[-105, 52], [130, 52]]) },
    ],
  },
  {
    id: 'layer-sleman-bld',
    projectId: 'proj-sleman-courtyard',
    name: 'Bangunan Sekitar Sleman',
    sourceType: 'manual',
    category: 'building',
    color: '#DFD9CE',
    fillOpacity: 0.95,
    lineWidth: 1,
    visible: true,
    zIndex: 4,
    featureCount: 4,
    createdBy: 'system',
    features: [
      { id: 'sl-b1', geometryType: 'Polygon', name: 'Kios & Apotek Palagan', kind: 'commercial', coords: rectPolygon(110.3822, -7.7176, -80, -135, 36, 24) },
      { id: 'sl-b2', geometryType: 'Polygon', name: 'Rumah Makan Jogja', kind: 'commercial', coords: rectPolygon(110.3822, -7.7176, -10, -135, 42, 24) },
      { id: 'sl-b3', geometryType: 'Polygon', name: 'Perumahan Tetangga 1', kind: 'residential', coords: rectPolygon(110.3822, -7.7176, -205, -35, 34, 24) },
      { id: 'sl-b4', geometryType: 'Polygon', name: 'Perumahan Tetangga 2', kind: 'residential', coords: rectPolygon(110.3822, -7.7176, -205, 10, 36, 24) },
    ],
  },
];

export interface HistoricalSalesPoint {
  month: string;
  revenue: number;
  target: number;
  unitsSold: number;
}

// Baseline monthly performance reference used when no historical closed transactions exist yet.
export const BASELINE_MONTHLY_REVENUE: HistoricalSalesPoint[] = [
  { month: 'Jul', revenue: 4_200_000_000, target: 4_500_000_000, unitsSold: 3 },
  { month: 'Agu', revenue: 5_950_000_000, target: 5_000_000_000, unitsSold: 4 },
  { month: 'Sep', revenue: 4_850_000_000, target: 5_200_000_000, unitsSold: 3 },
  { month: 'Okt', revenue: 7_300_000_000, target: 6_000_000_000, unitsSold: 5 },
  { month: 'Nov', revenue: 6_120_000_000, target: 6_500_000_000, unitsSold: 4 },
  { month: 'Des', revenue: 8_460_000_000, target: 7_500_000_000, unitsSold: 6 },
];
