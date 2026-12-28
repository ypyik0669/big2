/** The part of three.js that the tables use. The library itself comes without types. */
declare module 'three' {
  type Colour = number | string | Color;
  interface XYZ {
    x: number;
    y: number;
    z: number;
  }

  export class Vector3 implements XYZ {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    setScalar(value: number): this;
    copy(other: XYZ): this;
    clone(): Vector3;
    add(other: XYZ): this;
    sub(other: XYZ): this;
    addScaledVector(other: XYZ, scale: number): this;
    multiplyScalar(scale: number): this;
    lerp(to: XYZ, t: number): this;
    lerpVectors(from: XYZ, to: XYZ, t: number): this;
    normalize(): this;
    length(): number;
    distanceTo(other: XYZ): number;
    project(camera: Camera): this;
    unproject(camera: Camera): this;
    dot(other: Vector3): number;
    cross(other: XYZ): this;
    applyMatrix4(matrix: Matrix4): this;
    applyQuaternion(quaternion: Quaternion): this;
  }
  export class Euler implements XYZ {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number, order?: string);
    set(x: number, y: number, z: number, order?: string): this;
    copy(other: Euler): this;
    clone(): Euler;
    setFromQuaternion(quaternion: Quaternion): this;
  }
  export class Quaternion {
    x: number;
    y: number;
    z: number;
    w: number;
    copy(other: Quaternion): this;
    clone(): Quaternion;
    setFromEuler(euler: Euler): this;
    setFromAxisAngle(axis: Vector3, angle: number): this;
    premultiply(other: Quaternion): this;
    setFromUnitVectors(from: Vector3, to: Vector3): this;
    slerpQuaternions(from: Quaternion, to: Quaternion, t: number): this;
    slerp(to: Quaternion, t: number): this;
    multiply(other: Quaternion): this;
    dot(other: Quaternion): number;
  }
  export class Matrix4 {
    compose(position: XYZ, quaternion: Quaternion, scale: XYZ): this;
  }
  export class Color {
    constructor(colour?: Colour);
    set(colour: Colour): this;
    setScalar(value: number): this;
    setRGB(r: number, g: number, b: number): this;
    copy(other: Color): this;
    clone(): Color;
    lerp(to: Color, t: number): this;
    lerpColors(from: Color, to: Color, t: number): this;
    multiplyScalar(value: number): this;
    getHexString(): string;
  }

  export class Object3D {
    position: Vector3;
    rotation: Euler;
    quaternion: Quaternion;
    scale: Vector3;
    parent: Object3D | null;
    children: Object3D[];
    visible: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
    frustumCulled: boolean;
    renderOrder: number;
    add(...objects: Object3D[]): this;
    remove(...objects: Object3D[]): this;
    lookAt(x: number | XYZ, y?: number, z?: number): void;
    localToWorld(point: Vector3): Vector3;
    getWorldPosition(into: Vector3): Vector3;
    clone(): this;
    clear(): this;
    updateMatrixWorld(force?: boolean): void;
    traverse(visit: (object: Object3D) => void): void;
  }
  export class Group extends Object3D {}
  export class Scene extends Object3D {
    background: Color | null;
    fog: Fog | null;
    environment: Texture | null;
    environmentIntensity: number;
  }
  export class Fog {
    constructor(colour: Colour, near: number, far: number);
  }

  export class BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number);
    count: number;
    needsUpdate: boolean;
    getX(index: number): number;
    getY(index: number): number;
    getZ(index: number): number;
    setX(index: number, x: number): this;
    setY(index: number, y: number): this;
    setZ(index: number, z: number): this;
    setXY(index: number, x: number, y: number): this;
    setXYZ(index: number, x: number, y: number, z: number): this;
    setXYZW(index: number, x: number, y: number, z: number, w: number): this;
  }
  export class InstancedBufferAttribute extends BufferAttribute {
    setUsage(usage: number): this;
  }
  export class BufferGeometry {
    attributes: Record<string, BufferAttribute> & { position: BufferAttribute; uv: BufferAttribute };
    setAttribute(name: string, attribute: BufferAttribute): this;
    computeVertexNormals(): void;
    translate(x: number, y: number, z: number): this;
    scale(x: number, y: number, z: number): this;
    clearGroups(): void;
    clone(): BufferGeometry;
    dispose(): void;
  }
  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
  }
  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number);
  }
  export class SphereGeometry extends BufferGeometry {
    constructor(radius?: number, widthSegments?: number, heightSegments?: number, phiStart?: number, phiLength?: number, thetaStart?: number, thetaLength?: number);
  }
  export class RingGeometry extends BufferGeometry {
    constructor(inner?: number, outer?: number, segments?: number);
  }
  export class CapsuleGeometry extends BufferGeometry {
    constructor(radius?: number, length?: number, capSegments?: number, radialSegments?: number);
  }
  export class CylinderGeometry extends BufferGeometry {
    constructor(top?: number, bottom?: number, height?: number, radialSegments?: number, heightSegments?: number, openEnded?: boolean, thetaStart?: number, thetaLength?: number);
  }
  export class ConeGeometry extends BufferGeometry {
    constructor(radius?: number, height?: number, radialSegments?: number);
  }
  export class TorusGeometry extends BufferGeometry {
    constructor(radius?: number, tube?: number, radialSegments?: number, tubularSegments?: number, arc?: number);
  }
  export class Vector2 {
    constructor(x: number, y: number);
  }
  export class LatheGeometry extends BufferGeometry {
    constructor(points: Vector2[], segments?: number, phiStart?: number, phiLength?: number);
  }
  export class CircleGeometry extends BufferGeometry {
    constructor(radius?: number, segments?: number);
  }
  export class Shape {
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    quadraticCurveTo(cx: number, cy: number, x: number, y: number): this;
    bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): this;
  }
  export class ShapeGeometry extends BufferGeometry {
    constructor(shape: Shape, curveSegments?: number);
  }
  export class ExtrudeGeometry extends BufferGeometry {
    constructor(shape: Shape, options: { depth: number; bevelEnabled: boolean; curveSegments?: number; bevelSize?: number; bevelThickness?: number; bevelSegments?: number });
  }
  export class Curve3 {
    getPoint(t: number, into?: Vector3): Vector3;
  }
  export class CatmullRomCurve3 extends Curve3 {
    constructor(points: Vector3[], closed?: boolean);
  }
  export class QuadraticBezierCurve3 extends Curve3 {
    constructor(from: Vector3, by: Vector3, to: Vector3);
  }
  export class TubeGeometry extends BufferGeometry {
    constructor(path: Curve3, tubularSegments?: number, radius?: number, radialSegments?: number, closed?: boolean);
  }

  export class Texture {
    colorSpace: string;
    anisotropy: number;
    wrapS: number;
    wrapT: number;
    repeat: { set(x: number, y: number): void };
    offset: { set(x: number, y: number): void };
    flipY: boolean;
    needsUpdate: boolean;
    generateMipmaps: boolean;
    minFilter: number;
    image: unknown;
    readonly isTexture: true;
    constructor(image?: unknown);
    dispose(): void;
  }
  export class CanvasTexture extends Texture {}

  interface Shader {
    uniforms: Record<string, { value: unknown }>;
    vertexShader: string;
    fragmentShader: string;
  }
  interface MaterialOptions {
    color?: Colour;
    map?: Texture | null;
    transparent?: boolean;
    opacity?: number;
    alphaTest?: number;
    depthWrite?: boolean;
    depthTest?: boolean;
    side?: number;
    fog?: boolean;
    toneMapped?: boolean;
    roughness?: number;
    metalness?: number;
    emissive?: Colour;
    emissiveIntensity?: number;
    emissiveMap?: Texture | null;
    normalMap?: Texture | null;
    bumpMap?: Texture | null;
    bumpScale?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
    specularIntensity?: number;
    envMapIntensity?: number;
    blending?: number;
    vertexColors?: boolean;
  }
  export class Material {
    constructor(options?: MaterialOptions);
    transparent: boolean;
    opacity: number;
    visible: boolean;
    needsUpdate: boolean;
    onBeforeCompile: (shader: Shader) => void;
    dispose(): void;
  }
  export class MeshBasicMaterial extends Material {
    map: Texture | null;
    color: Color;
  }
  export class MeshStandardMaterial extends MeshBasicMaterial {
    emissive: Color;
    emissiveIntensity: number;
    roughness: number;
  }
  export class MeshPhysicalMaterial extends MeshStandardMaterial {}
  /** Shows nothing but the shadows that fall on it. */
  export class ShadowMaterial extends Material {
    color: Color;
  }

  export class Mesh<M extends Material | Material[] = Material> extends Object3D {
    constructor(geometry: BufferGeometry, material: M);
    geometry: BufferGeometry;
    material: M;
  }
  export class InstancedMesh<M extends Material = Material> extends Mesh<M> {
    constructor(geometry: BufferGeometry, material: M, count: number);
    count: number;
    instanceMatrix: InstancedBufferAttribute;
    instanceColor: InstancedBufferAttribute | null;
    setMatrixAt(index: number, matrix: Matrix4): void;
    setColorAt(index: number, colour: Color): void;
    dispose(): void;
  }

  export class Light extends Object3D {
    intensity: number;
    color: Color;
  }
  export class DirectionalLight extends Light {
    constructor(colour: Colour, intensity: number);
    target: Object3D;
    shadow: { mapSize: { set(w: number, h: number): void }; camera: object; bias: number; normalBias: number; radius: number; map: { dispose(): void } | null };
  }
  export class HemisphereLight extends Light {
    constructor(sky: Colour, ground: Colour, intensity: number);
  }
  export class PointLight extends Light {
    constructor(colour: Colour, intensity: number, distance?: number, decay?: number);
  }

  export class Camera extends Object3D {}
  export class PerspectiveCamera extends Camera {
    constructor(fov: number, aspect: number, near: number, far: number);
    fov: number;
    aspect: number;
    updateProjectionMatrix(): void;
    setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
  }
  export class WebGLRenderer {
    constructor(options: { canvas: HTMLCanvasElement; antialias?: boolean; powerPreference?: string; alpha?: boolean });
    setClearColor(colour: Colour, alpha: number): void;
    toneMapping: number;
    toneMappingExposure: number;
    shadowMap: { enabled: boolean; type: number; autoUpdate: boolean; needsUpdate: boolean };
    setPixelRatio(ratio: number): void;
    getPixelRatio(): number;
    setSize(width: number, height: number, style?: boolean): void;
    render(scene: Scene, camera: Camera): void;
    compile(scene: Object3D, camera: Camera, lights?: Scene): void;
    initTexture(texture: Texture): void;
    dispose(): void;
    forceContextLoss(): void;
    info: { render: { calls: number; triangles: number } };
  }
  export class PMREMGenerator {
    constructor(renderer: WebGLRenderer);
    fromScene(scene: Scene, sigma?: number): { texture: Texture };
    dispose(): void;
  }

  export const BackSide: number;
  export const DoubleSide: number;
  export const SRGBColorSpace: string;
  export const RepeatWrapping: number;
  export const LinearMipmapLinearFilter: number;
  export const LinearFilter: number;
  export const NeutralToneMapping: number;
  export const PCFSoftShadowMap: number;
  export const AdditiveBlending: number;
  export const DynamicDrawUsage: number;
}
declare module 'three/addons/geometries/RoundedBoxGeometry.js' {
  import type { BufferGeometry } from 'three';
  export class RoundedBoxGeometry extends BufferGeometry {
    constructor(width: number, height: number, depth: number, segments: number, radius: number);
  }
}
