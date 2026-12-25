import type { SitePage, SitePageSlug } from '../types/domain';

export const SITE_PAGE_SLUGS: SitePageSlug[] = ['about', 'terms', 'privacy'];

export const DEFAULT_SITE_PAGES: SitePage[] = [
  {
    slug: 'about',
    title: 'Tentang Kami',
    subtitle: 'Platform pemasaran dan pengelolaan kavling perumahan multi-proyek berbasis peta interaktif.',
    content: `## Siapa Kami

**NusaLahan** hadir untuk memudahkan calon pembeli, tim pemasaran, dan pengembang properti dalam memantau ketersediaan kavling, membandingkan tipe rumah, serta merencanakan pembelian hunian secara transparan.

Melalui peta vektor interaktif yang akurat, setiap proyek dan cluster disajikan lengkap dengan orientasi arah hadap, estimasi luas tanah, spesifikasi bangunan, dan status unit yang diperbarui secara langsung.

## Keunggulan Layanan

- **Peta Kavling Akurat** — Tinjau posisi kavling, akses jalan, dan lingkungan sekitar dalam tampilan siteplan maupun peta kawasan.
- **Informasi Harga Transparan** — Harga penawaran, luas tanah, luas bangunan, serta simulasi angsuran KPR tersaji jelas untuk setiap unit.
- **Proses Pemesanan Terintegrasi** — Ajukan pemesanan unit langsung dari peta dan pantau riwayat verifikasi pembayaran dalam satu akun.
- **Pengelolaan Multi-Proyek** — Pengembang dan tim sales dapat mengelola inventaris kavling, tipe rumah, serta laporan keuangan lintas kota.

## Komitmen Kami

> Setiap keputusan membeli hunian dimulai dari data lokasi dan legalitas yang jelas, mudah dipahami, serta dapat diverifikasi.

## Area Layanan & Kontak

Saat ini NusaLahan mendukung proyek hunian di **Bogor, Bandung, Yogyakarta, dan Padang**, serta terbuka untuk kemitraan pengembang di seluruh Indonesia.

- Email: [halo@nusalahan.id](mailto:halo@nusalahan.id)
- Layanan Informasi: Senin–Sabtu, pukul 09.00–17.00 WIB`,
    updatedBy: 'Tim NusaLahan',
    updatedAt: '2026-12-24T00:00:00.000Z',
  },
  {
    slug: 'terms',
    title: 'Syarat & Ketentuan',
    subtitle: 'Ketentuan penggunaan platform peta kavling, simulasi KPR, dan layanan pemesanan unit NusaLahan.',
    content: `## 1. Penerimaan Ketentuan

Dengan mengakses atau menggunakan platform **NusaLahan**, Anda menyatakan telah membaca, memahami, dan menyetujui seluruh syarat dan ketentuan yang tercantum di halaman ini.

## 2. Informasi Kavling & Ketersediaan Unit

- Seluruh informasi lokasi, poligon kavling, ukuran luas tanah/bangunan, arah hadap, dan harga ditampilkan berdasarkan data terbaru yang diperbarui oleh pengelola proyek.
- Status ketersediaan unit (*Tersedia*, *Dipesan*, *Cadangan*, atau *Terjual*) dapat berubah sewaktu-waktu sesuai proses verifikasi transaksi di kantor pemasaran.
- Visualisasi peta dan estimasi jarak bersifat sebagai panduan perencanaan; ukuran final mengacu pada dokumen sertifikat dan pengukuran resmi dari pengembang.

## 3. Simulasi KPR

Hasil perhitungan pada fitur **Simulasi KPR** merupakan *estimasi awal* berdasarkan suku bunga dan tenor yang Anda pilih. Ketentuan suku bunga aktual, biaya provisi, administrasi, asuransi, dan persetujuan kredit sepenuhnya mengikuti kebijakan bank penyedia KPR.

## 4. Pemesanan & Pembayaran

- Pengajuan pemesanan unit melalui aplikasi memerlukan data identitas dan kontak yang benar serta dapat dihubungi oleh tim sales.
- Unit dianggap terkonfirmasi dipesan setelah pembayaran tanda jadi diverifikasi oleh administrator proyek.
- Pembatalan, pengalihan unit, atau pengembalian dana mengikuti perjanjian tertulis pada Surat Pemesanan Rumah (SPR) masing-masing proyek.

## 5. Hak Kekayaan Intelektual & Larangan Penggunaan

Seluruh konten, tata letak antarmuka, peta siteplan olahan, serta data katalog pada platform ini dilindungi oleh ketentuan hukum yang berlaku. Pengguna dilarang menyalin, mendistribusikan ulang, atau memodifikasi data tanpa izin tertulis dari pengelola.

## 6. Perubahan Ketentuan

Kami dapat memperbarui Syarat & Ketentuan ini sewaktu-waktu untuk menyesuaikan layanan maupun regulasi terbaru. Tanggal pembaruan terakhir akan selalu tercantum di bagian atas halaman ini.`,
    updatedBy: 'Tim NusaLahan',
    updatedAt: '2026-12-24T00:00:00.000Z',
  },
  {
    slug: 'privacy',
    title: 'Kebijakan Privasi',
    subtitle: 'Bagaimana NusaLahan mengumpulkan, menggunakan, dan melindungi data pribadi Anda.',
    content: `## 1. Data yang Kami Kumpulkan

Kami mengumpulkan informasi yang relevan untuk mendukung layanan informasi properti dan pemesanan unit, meliputi:

- **Data Identitas & Kontak** — Nama lengkap, alamat email, nomor WhatsApp, dan alamat domisili saat Anda membuat akun atau mengajukan pemesanan.
- **Data Lokasi Opsional** — Koordinat GPS hanya diakses apabila Anda memberikan izin secara eksplisit melalui perangkat, digunakan untuk menampilkan posisi referensi pada peta.
- **Data Transaksi & Pemesanan** — Riwayat pilihan kavling, skema pembayaran, dan catatan verifikasi pembayaran terkait unit yang Anda pesan.

## 2. Tujuan Penggunaan Data

Data pribadi Anda digunakan secara terbatas untuk:

1. Memproses permintaan pemesanan unit dan menghubungkan Anda dengan konsultan properti resmi proyek.
2. Menyediakan riwayat transaksi, dokumen brosur, serta akses fitur sesuai peran akun Anda.
3. Meningkatkan kualitas akurasi peta kawasan, keandalan sistem, dan keamanan akses aplikasi.

## 3. Perlindungan & Penyimpanan Data

- Kata sandi pengguna disimpan dalam bentuk terenkripsi satu arah (*scrypt*) dan tidak pernah ditampilkan kembali dalam bentuk teks asli.
- Akses ke data administratif, laporan keuangan, dan pengelolaan konten dibatasi berdasarkan peran akun yang diverifikasi di server.
- Seluruh pertukaran data akun dan transaksi melalui autentikasi sesi yang terkontrol.

## 4. Pembagian Data kepada Pihak Ketiga

NusaLahan **tidak menjual atau menyewakan** data pribadi pengguna kepada pihak ketiga mana pun. Informasi hanya dapat dibagikan kepada pihak terkait apabila diperlukan untuk penyelesaian transaksi properti, proses pengajuan KPR atas persetujuan Anda, atau kewajiban hukum yang sah.

## 5. Hak Pengguna

Anda berhak meminta pembaruan atau perbaikan data kontak pribadi Anda dengan menghubungi administrator proyek atau melalui email [privasi@nusalahan.id](mailto:privasi@nusalahan.id).`,
    updatedBy: 'Tim NusaLahan',
    updatedAt: '2026-12-24T00:00:00.000Z',
  },
];

export function getDefaultSitePage(slug: SitePageSlug): SitePage {
  return (
    DEFAULT_SITE_PAGES.find((p) => p.slug === slug) ?? DEFAULT_SITE_PAGES[0]
  );
}
