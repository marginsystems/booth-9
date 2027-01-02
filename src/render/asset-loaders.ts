import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { LOOK, PHONE } from './device-look.ts';

type OnProgress = (event: ProgressEvent) => void;

export interface TextureSource {
  loadAsync: (url: string, onProgress?: OnProgress) => Promise<THREE.Texture>;
}

export interface AssetLoaders {
  models: GLTFLoader;
  textures: TextureSource;
  /** Hears of every picture that the models fetch from public/shared/. */
  sharedPictures: THREE.LoadingManager;
  dispose: () => void;
}

/** Runs at most `limit` jobs at once; the rest wait their turn. */
export function createQueue(limit: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async (job) => {
    if (running < limit) running++;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

const downloadPhoneCopy = (url: string, onProgress?: OnProgress): Promise<ArrayBuffer> =>
  new THREE.FileLoader<ArrayBuffer>().setResponseType('arraybuffer').loadAsync(LOOK.assets + url, onProgress);

/** The unpacked copy of a picture is only needed until the graphics card has it. */
function dropUnpackedCopy(texture: THREE.Texture): void {
  texture.mipmaps = [];
}

/**
 * Loads the phone models. They all download at once and are unpacked in turns: three files and three pictures at a
 * time. A picture goes to the graphics card as soon as it is unpacked, and models that show the same picture (cars,
 * hair) share one copy.
 */
class PhoneModelLoader extends GLTFLoader {
  private readonly files = createQueue(3);

  constructor(renderer: THREE.WebGLRenderer, ktx2: KTX2Loader, pictures: ReturnType<typeof createQueue>) {
    super();
    this.setMeshoptDecoder(MeshoptDecoder);
    const shared = new Map<string, Promise<THREE.Texture>>();
    // Takes the place of the loader's own handler of this name
    this.register((parser) => ({
      name: 'KHR_texture_basisu',
      loadTexture: (index) => {
        const { json } = parser;
        const { extensions, sampler } = json.textures[index];
        const source: number = extensions.KHR_texture_basisu.source;
        const key = `${json.images[source].name} ${JSON.stringify(json.samplers?.[sampler])}`;
        let picture = shared.get(key);
        if (!picture) {
          picture = pictures(async () => {
            const texture = await parser.loadTextureImage(index, source, ktx2);
            if (!texture) return texture; // It failed to load: three.js then leaves the surface plain
            texture.anisotropy = LOOK.anisotropy;
            renderer.initTexture(texture);
            dropUnpackedCopy(texture);
            return texture;
          });
          shared.set(key, picture);
        }
        return picture;
      },
    }));
  }

  override async loadAsync(url: string, onProgress?: OnProgress): Promise<GLTF> {
    const file = await downloadPhoneCopy(url, onProgress);
    // The parser holds the whole downloaded file
    return this.files(async () => Object.assign(await this.parseAsync(file, ''), { parser: null }));
  }
}

export function createAssetLoaders(renderer: THREE.WebGLRenderer): AssetLoaders {
  // Three.js 0.186.1 resolves the Vite-bundled Basis transcoder via import.meta.url with zero CDN fetches
  const sharedPictures = new THREE.LoadingManager();
  const ktx2 = new KTX2Loader(sharedPictures).detectSupport(renderer);
  const dispose = () => ktx2.dispose();
  if (!PHONE) {
    const models = new GLTFLoader(sharedPictures).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
    return { models, textures: new THREE.TextureLoader(), sharedPictures, dispose };
  }
  ktx2.setWorkerLimit(2);
  const pictures = createQueue(3);
  return {
    models: new PhoneModelLoader(renderer, ktx2, pictures),
    textures: {
      async loadAsync(url, onProgress) {
        const file = await downloadPhoneCopy(url.replace(/\.\w+$/, '.ktx2'), onProgress);
        const texture = await pictures(
          () => new Promise<THREE.CompressedTexture>((done, failed) => ktx2.parse(file, done, failed)),
        );
        texture.onUpdate = () => dropUnpackedCopy(texture);
        return texture;
      },
    },
    sharedPictures,
    dispose,
  };
}
