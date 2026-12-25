export type UserRole = 'buyer' | 'sales' | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LngLatPoint {
  lng: number;
  lat: number;
}

export type LotStatus = 'available' | 'booked' | 'sold' | 'reserved';
export type LotOrientation =
  | 'Utara'
  | 'Selatan'
  | 'Timur'
  | 'Barat'
  | 'Timur Laut'
  | 'Barat Laut'
  | 'Tenggara'
  | 'Barat Daya';

export type LayerCategory = 'building' | 'road' | 'water' | 'landuse' | 'facility' | 'boundary';
export type LayerSourceType = 'osm_pbf' | 'geojson' | 'manual';

export type PaymentMethod = 'kpr' | 'cash_keras' | 'cash_bertahap';
export type BookingStatus = 'pending' | 'confirmed' | 'akad_sold' | 'cancelled';
export type TransactionType =
  | 'booking_fee'
  | 'down_payment'
  | 'installment'
  | 'kpr_disbursement'
  | 'refund';
export type TransactionStatus = 'pending' | 'verified' | 'rejected';

export interface Developer {
  id: string;
  name: string;
  contactPerson?: string;
  whatsapp?: string;
  phone?: string;
  email?: string;
  website?: string;
  officeAddress?: string;
  officeHours?: string;
  officeLat?: number | null;
  officeLng?: number | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Project {
  id: string;
  developerId?: string | null;
  name: string;
  city: string;
  address?: string;
  description?: string;
  centerLng: number;
  centerLat: number;
  defaultZoom: number;
  heroImage?: string;
  highlights?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Cluster {
  id: string;
  projectId: string;
  name: string;
  code: string;
  description?: string;
  centerLng: number;
  centerLat: number;
  defaultZoom: number;
  isDefault?: boolean;
  boundaryPoints?: LngLatPoint[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseType {
  id: string;
  projectId: string;
  name: string;
  code: string;
  buildingArea: number;
  landArea: number;
  bedrooms: number;
  bathrooms: number;
  floors?: number;
  carport?: number;
  electricityVa?: number;
  basePrice: number;
  imageUrl?: string;
  tagline?: string;
  description?: string;
  roofSpec?: string;
  wallSpec?: string;
  floorSpec?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Lot {
  id: string;
  projectId: string;
  clusterId: string;
  houseTypeId: string;
  block: string;
  unitNumber: string;
  code: string;
  landArea: number;
  buildingArea: number;
  orientation: LotOrientation;
  price: number;
  status: LotStatus;
  notes?: string;
  polygonPoints: LngLatPoint[];
  centroidLng: number;
  centroidLat: number;
  activeBookingId?: string | null;
  assignedSalesName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoredMapFeature {
  id: string;
  geometryType: 'Point' | 'LineString' | 'Polygon';
  category?: LayerCategory;
  name?: string;
  kind?: string;
  coords: LngLatPoint[];
}

export interface CustomLayer {
  id: string;
  projectId: string;
  name: string;
  sourceType: LayerSourceType;
  category: LayerCategory;
  color: string;
  fillOpacity: number;
  lineWidth: number;
  visible: boolean;
  zIndex: number;
  featureCount: number;
  createdBy: string;
  isGlobal?: boolean;
  features?: StoredMapFeature[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EditableRoadSegment {
  extId: string;
  name: string;
  kind: string;
  coords: LngLatPoint[];
  lengthMeters: number;
}

export interface KprSchemeSnapshot {
  rateMode: 'annuity' | 'flat' | 'tiered';
  dpPercent: number;
  dpAmount: number;
  loanPrincipal: number;
  tenorYears: number;
  interestRate: number;
  fixedYears?: number;
  floatingRate?: number;
  estimatedMonthly: number;
  floatingMonthly?: number;
}

export interface Booking {
  id: string;
  bookingCode: string;
  projectId: string;
  clusterId: string;
  lotId: string;
  lotCode: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  paymentMethod: PaymentMethod;
  bookingFee: number;
  unitPrice: number;
  kprScheme?: KprSchemeSnapshot | null;
  status: BookingStatus;
  salesName?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FinancialTransaction {
  id: string;
  txCode: string;
  projectId: string;
  bookingId: string;
  lotId: string;
  lotCode: string;
  buyerUid: string;
  type: TransactionType;
  amount: number;
  paymentChannel: string;
  status: TransactionStatus;
  referenceNote?: string;
  transactionDate: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SitePageSlug = 'about' | 'terms' | 'privacy';

export interface SitePage {
  slug: SitePageSlug;
  title: string;
  subtitle: string;
  content: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

export type AppView = 'map' | 'brochure' | 'kpr' | 'bookings' | 'admin' | SitePageSlug;
