declare module 'osm-pbf-parser' {
  import type { Transform } from 'stream';
  export default function parseOSM(): Transform;
}
