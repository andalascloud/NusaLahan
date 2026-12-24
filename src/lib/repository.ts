import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { sanitizeId } from './formatters';
import {
  INITIAL_CLUSTERS,
  INITIAL_CUSTOM_LAYERS,
  INITIAL_HOUSE_TYPES,
  INITIAL_LOTS,
  INITIAL_PROJECTS,
} from '../data/catalogSeed';
import type {
  Booking,
  BookingStatus,
  Cluster,
  CustomLayer,
  FinancialTransaction,
  HouseType,
  KprSchemeSnapshot,
  LayerCategory,
  LayerSourceType,
  Lot,
  LotStatus,
  PaymentMethod,
  Project,
  StoredMapFeature,
  TransactionStatus,
  TransactionType,
  UserProfile,
  UserRole,
} from '../types/domain';

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const isBootAdmin =
      user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const role: UserRole = isBootAdmin ? 'admin' : 'buyer';
    const profile: UserProfile = {
      uid: user.uid,
      email: user.email ?? '',
      displayName: (user.displayName || user.email?.split('@')[0] || 'Pengguna').slice(0, 120),
      role,
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserRole(targetUid: string, role: UserRole): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CatalogBundle {
  projects: Project[];
  clusters: Cluster[];
  houseTypes: HouseType[];
  lots: Lot[];
  customLayers: CustomLayer[];
  isPersisted: boolean;
}

export async function fetchPublicCatalog(): Promise<CatalogBundle> {
  try {
    const [projSnap, clsSnap, htSnap, lotSnap, layerSnap] = await Promise.all([
      getDocs(query(collection(db, 'projects'), limit(30))),
      getDocs(query(collection(db, 'clusters'), limit(80))),
      getDocs(query(collection(db, 'houseTypes'), limit(80))),
      getDocs(query(collection(db, 'lots'), limit(400))),
      getDocs(query(collection(db, 'customLayers'), limit(40))),
    ]);

    if (projSnap.empty) {
      return {
        projects: INITIAL_PROJECTS,
        clusters: INITIAL_CLUSTERS,
        houseTypes: INITIAL_HOUSE_TYPES,
        lots: INITIAL_LOTS,
        customLayers: INITIAL_CUSTOM_LAYERS,
        isPersisted: false,
      };
    }

    const customLayers: CustomLayer[] = await Promise.all(
      layerSnap.docs.map(async (d) => {
        const layer = d.data() as CustomLayer;
        const chunksSnap = await getDocs(
          query(collection(db, 'customLayers', layer.id, 'chunks'), limit(55)),
        );
        const features: StoredMapFeature[] = [];
        chunksSnap.docs
          .sort((a, b) => (a.data().chunkIndex ?? 0) - (b.data().chunkIndex ?? 0))
          .forEach((chunkDoc) => {
            const chunkFeatures = chunkDoc.data().features as StoredMapFeature[] | undefined;
            if (Array.isArray(chunkFeatures)) {
              features.push(...chunkFeatures);
            }
          });
        return { ...layer, features };
      }),
    );

    return {
      projects: projSnap.docs.map((d) => d.data() as Project),
      clusters: clsSnap.docs.map((d) => d.data() as Cluster),
      houseTypes: htSnap.docs.map((d) => d.data() as HouseType),
      lots: lotSnap.docs.map((d) => d.data() as Lot),
      customLayers: customLayers.sort((a, b) => a.zIndex - b.zIndex),
      isPersisted: true,
    };
  } catch (error) {
    console.warn('Menggunakan katalog lokal sementara karena pembacaan Firestore gagal:', error);
    return {
      projects: INITIAL_PROJECTS,
      clusters: INITIAL_CLUSTERS,
      houseTypes: INITIAL_HOUSE_TYPES,
      lots: INITIAL_LOTS,
      customLayers: INITIAL_CUSTOM_LAYERS,
      isPersisted: false,
    };
  }
}

export async function seedCatalogToFirestore(adminUid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    const ts = serverTimestamp();

    for (const p of INITIAL_PROJECTS) {
      batch.set(
        doc(db, 'projects', p.id),
        stripUndefined({ ...p, createdAt: ts, updatedAt: ts }),
      );
    }
    for (const c of INITIAL_CLUSTERS) {
      batch.set(
        doc(db, 'clusters', c.id),
        stripUndefined({ ...c, createdAt: ts, updatedAt: ts }),
      );
    }
    for (const h of INITIAL_HOUSE_TYPES) {
      batch.set(
        doc(db, 'houseTypes', h.id),
        stripUndefined({ ...h, createdAt: ts, updatedAt: ts }),
      );
    }
    for (const l of INITIAL_LOTS) {
      batch.set(
        doc(db, 'lots', l.id),
        stripUndefined({ ...l, createdAt: ts, updatedAt: ts }),
      );
    }
    batch.set(doc(db, 'appMeta', 'bootstrap'), {
      seeded: true,
      seededBy: adminUid,
      seededAt: ts,
    });
    await batch.commit();

    // Persist default custom layers and their feature chunks sequentially to respect parent rules
    for (const layer of INITIAL_CUSTOM_LAYERS) {
      const { features = [], ...meta } = layer;
      await setDoc(doc(db, 'customLayers', layer.id), {
        ...meta,
        createdBy: adminUid,
        featureCount: features.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (features.length > 0) {
        await setDoc(doc(db, 'customLayers', layer.id, 'chunks', 'chunk-0'), {
          chunkIndex: 0,
          features: features.slice(0, 100),
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedCatalogToFirestore');
  }
}

export async function refreshDefaultOsmBrightLayers(adminUid: string): Promise<void> {
  try {
    for (const layer of INITIAL_CUSTOM_LAYERS) {
      const { features = [], ...meta } = layer;
      const chunksSnap = await getDocs(query(collection(db, 'customLayers', layer.id, 'chunks'), limit(20)));
      if (!chunksSnap.empty) {
        const delBatch = writeBatch(db);
        chunksSnap.docs.forEach((d) => delBatch.delete(d.ref));
        await delBatch.commit();
      }
      await setDoc(doc(db, 'customLayers', layer.id), {
        ...meta,
        createdBy: adminUid,
        featureCount: features.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (features.length > 0) {
        await setDoc(doc(db, 'customLayers', layer.id, 'chunks', 'chunk-0'), {
          chunkIndex: 0,
          features: features.slice(0, 100),
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'refreshDefaultOsmBrightLayers');
  }
}

export async function saveProject(project: Omit<Project, 'createdAt' | 'updatedAt'>): Promise<void> {
  const id = sanitizeId(project.id || project.name);
  const path = `projects/${id}`;
  try {
    const ref = doc(db, 'projects', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(
        ref,
        stripUndefined({
          name: project.name.slice(0, 120),
          city: project.city.slice(0, 80),
          address: (project.address ?? '').slice(0, 240),
          description: (project.description ?? '').slice(0, 1200),
          centerLng: project.centerLng,
          centerLat: project.centerLat,
          defaultZoom: project.defaultZoom,
          heroImage: (project.heroImage ?? '').slice(0, 320),
          highlights: (project.highlights ?? []).slice(0, 8),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      await setDoc(
        ref,
        stripUndefined({
          ...project,
          id,
          name: project.name.slice(0, 120),
          city: project.city.slice(0, 80),
          address: (project.address ?? '').slice(0, 240),
          description: (project.description ?? '').slice(0, 1200),
          highlights: (project.highlights ?? []).slice(0, 8),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLot(lot: Omit<Lot, 'createdAt' | 'updatedAt'>): Promise<void> {
  const id = sanitizeId(lot.id || `${lot.clusterId}-${lot.code}`);
  const path = `lots/${id}`;
  try {
    const ref = doc(db, 'lots', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(
        ref,
        stripUndefined({
          clusterId: lot.clusterId,
          houseTypeId: lot.houseTypeId,
          block: lot.block.slice(0, 16),
          unitNumber: lot.unitNumber.slice(0, 16),
          code: lot.code.slice(0, 40),
          landArea: lot.landArea,
          buildingArea: lot.buildingArea,
          orientation: lot.orientation,
          price: lot.price,
          status: lot.status,
          notes: (lot.notes ?? '').slice(0, 400),
          polygonPoints: lot.polygonPoints.slice(0, 40),
          centroidLng: lot.centroidLng,
          centroidLat: lot.centroidLat,
          assignedSalesName: (lot.assignedSalesName ?? '').slice(0, 100),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      await setDoc(
        ref,
        stripUndefined({
          ...lot,
          id,
          block: lot.block.slice(0, 16),
          unitNumber: lot.unitNumber.slice(0, 16),
          code: lot.code.slice(0, 40),
          notes: (lot.notes ?? '').slice(0, 400),
          polygonPoints: lot.polygonPoints.slice(0, 40),
          assignedSalesName: (lot.assignedSalesName ?? '').slice(0, 100),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteLot(lotId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'lots', lotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lots/${lotId}`);
  }
}

export async function saveCustomLayerWithFeatures(params: {
  id?: string;
  projectId: string;
  name: string;
  sourceType: LayerSourceType;
  category: LayerCategory;
  color: string;
  fillOpacity: number;
  lineWidth: number;
  visible: boolean;
  zIndex: number;
  createdBy: string;
  features: StoredMapFeature[];
}): Promise<CustomLayer> {
  const id = sanitizeId(params.id || `layer-${Date.now()}`);
  const limitedFeatures = params.features.slice(0, 3500);
  const path = `customLayers/${id}`;
  try {
    const meta: CustomLayer = {
      id,
      projectId: params.projectId,
      name: params.name.slice(0, 120),
      sourceType: params.sourceType,
      category: params.category,
      color: params.color.slice(0, 24),
      fillOpacity: Math.min(1, Math.max(0, params.fillOpacity)),
      lineWidth: Math.min(12, Math.max(0, params.lineWidth)),
      visible: params.visible,
      zIndex: Math.min(100, Math.max(0, params.zIndex)),
      featureCount: limitedFeatures.length,
      createdBy: params.createdBy,
    };
    await setDoc(doc(db, 'customLayers', id), {
      ...meta,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const chunkSize = 100;
    for (let i = 0; i < limitedFeatures.length; i += chunkSize) {
      const chunkIdx = Math.floor(i / chunkSize);
      const slice = limitedFeatures.slice(i, i + chunkSize).map((f) => ({
        id: f.id.slice(0, 64),
        geometryType: f.geometryType,
        name: (f.name ?? '').slice(0, 100),
        kind: (f.kind ?? '').slice(0, 48),
        coords: f.coords.slice(0, 40),
      }));
      await setDoc(doc(db, 'customLayers', id, 'chunks', `chunk-${chunkIdx}`), {
        chunkIndex: chunkIdx,
        features: slice,
        createdAt: serverTimestamp(),
      });
    }

    return { ...meta, features: limitedFeatures };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCustomLayerMeta(
  layerId: string,
  patch: Partial<Pick<CustomLayer, 'name' | 'color' | 'fillOpacity' | 'lineWidth' | 'visible' | 'zIndex' | 'category'>>,
): Promise<void> {
  const path = `customLayers/${layerId}`;
  try {
    await updateDoc(doc(db, 'customLayers', layerId), {
      ...stripUndefined(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomLayer(layerId: string): Promise<void> {
  const path = `customLayers/${layerId}`;
  try {
    const chunksSnap = await getDocs(query(collection(db, 'customLayers', layerId, 'chunks'), limit(60)));
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'customLayers', layerId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createAtomicBooking(params: {
  lot: Lot;
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  paymentMethod: PaymentMethod;
  bookingFee: number;
  paymentChannel: string;
  kprScheme?: KprSchemeSnapshot | null;
  notes?: string;
}): Promise<{ booking: Booking; transaction: FinancialTransaction }> {
  const tsNum = Date.now();
  const bookingId = `bk-${tsNum}`;
  const txId = `tx-${tsNum}`;
  const bookingCode = `NL-BK-${String(tsNum).slice(-6)}`;
  const txCode = `NL-TX-${String(tsNum).slice(-6)}`;
  const todayIso = new Date().toISOString().slice(0, 10);

  const booking: Booking = {
    id: bookingId,
    bookingCode,
    projectId: params.lot.projectId,
    clusterId: params.lot.clusterId,
    lotId: params.lot.id,
    lotCode: params.lot.code,
    buyerUid: params.buyerUid,
    buyerName: params.buyerName.trim().slice(0, 120),
    buyerEmail: params.buyerEmail.trim().slice(0, 160),
    buyerPhone: params.buyerPhone.trim().slice(0, 32),
    paymentMethod: params.paymentMethod,
    bookingFee: Math.max(0, Math.round(params.bookingFee)),
    unitPrice: Math.round(params.lot.price),
    kprScheme: params.kprScheme ?? null,
    status: 'pending',
    salesName: params.lot.assignedSalesName ?? 'Tim Sales NusaLahan',
    notes: (params.notes ?? '').trim().slice(0, 600),
  };

  const transaction: FinancialTransaction = {
    id: txId,
    txCode,
    projectId: params.lot.projectId,
    bookingId,
    lotId: params.lot.id,
    lotCode: params.lot.code,
    buyerUid: params.buyerUid,
    type: 'booking_fee',
    amount: Math.max(1, Math.round(params.bookingFee)),
    paymentChannel: params.paymentChannel.trim().slice(0, 80) || 'Transfer Bank',
    status: 'pending',
    referenceNote: `Booking fee unit ${params.lot.code} (${bookingCode})`.slice(0, 300),
    transactionDate: todayIso,
    createdByUid: params.buyerUid,
  };

  try {
    await runTransaction(db, async (tx) => {
      const lotRef = doc(db, 'lots', params.lot.id);
      const lotSnap = await tx.get(lotRef);
      if (!lotSnap.exists()) {
        throw new Error('Kavling belum tersimpan di basis data. Silakan minta Admin memuat data awal terlebih dahulu.');
      }
      const lotData = lotSnap.data() as Lot;
      if (lotData.status !== 'available') {
        throw new Error(`Unit ${lotData.code} sudah tidak tersedia (${lotData.status}).`);
      }
      tx.update(lotRef, {
        status: 'booked',
        activeBookingId: bookingId,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'bookings', bookingId), {
        ...booking,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'financialTransactions', txId), {
        ...transaction,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return { booking, transaction };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('sudah tidak tersedia') || error.message.includes('belum tersimpan'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `bookings/${bookingId}`);
  }
}

export async function fetchBookingsForRole(uid: string, role: UserRole): Promise<Booking[]> {
  try {
    const q =
      role === 'admin' || role === 'sales'
        ? query(collection(db, 'bookings'), limit(200))
        : query(collection(db, 'bookings'), where('buyerUid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Booking);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

export async function fetchTransactionsForRole(
  uid: string,
  role: UserRole,
): Promise<FinancialTransaction[]> {
  try {
    const q =
      role === 'admin' || role === 'sales'
        ? query(collection(db, 'financialTransactions'), limit(300))
        : query(collection(db, 'financialTransactions'), where('buyerUid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FinancialTransaction);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'financialTransactions');
  }
}

export async function updateBookingAndLotStatus(params: {
  booking: Booking;
  nextStatus: BookingStatus;
  notes?: string;
  isStaff: boolean;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    const bkRef = doc(db, 'bookings', params.booking.id);
    batch.update(
      bkRef,
      stripUndefined({
        status: params.nextStatus,
        notes: params.notes !== undefined ? params.notes.slice(0, 600) : params.booking.notes,
        updatedAt: serverTimestamp(),
      }),
    );

    if (params.isStaff) {
      const lotStatus: LotStatus =
        params.nextStatus === 'akad_sold'
          ? 'sold'
          : params.nextStatus === 'cancelled'
            ? 'available'
            : 'booked';
      batch.update(doc(db, 'lots', params.booking.lotId), {
        status: lotStatus,
        activeBookingId: params.nextStatus === 'cancelled' ? null : params.booking.id,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${params.booking.id}`);
  }
}

export async function recordFinancialTransaction(params: {
  booking: Booking;
  type: TransactionType;
  amount: number;
  paymentChannel: string;
  status: TransactionStatus;
  referenceNote: string;
  transactionDate: string;
  createdByUid: string;
}): Promise<FinancialTransaction> {
  const tsNum = Date.now();
  const id = `tx-${tsNum}`;
  const txCode = `NL-TX-${String(tsNum).slice(-6)}`;
  const payload: FinancialTransaction = {
    id,
    txCode,
    projectId: params.booking.projectId,
    bookingId: params.booking.id,
    lotId: params.booking.lotId,
    lotCode: params.booking.lotCode,
    buyerUid: params.booking.buyerUid,
    type: params.type,
    amount: Math.max(1, Math.round(params.amount)),
    paymentChannel: params.paymentChannel.slice(0, 80),
    status: params.status,
    referenceNote: params.referenceNote.slice(0, 300),
    transactionDate: params.transactionDate.slice(0, 32),
    createdByUid: params.createdByUid,
  };
  try {
    await setDoc(doc(db, 'financialTransactions', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `financialTransactions/${id}`);
  }
}

export async function verifyFinancialTransaction(
  txId: string,
  status: TransactionStatus,
  referenceNote?: string,
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'financialTransactions', txId),
      stripUndefined({
        status,
        referenceNote: referenceNote !== undefined ? referenceNote.slice(0, 300) : undefined,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `financialTransactions/${txId}`);
  }
}
