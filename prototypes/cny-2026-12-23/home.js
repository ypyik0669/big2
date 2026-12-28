// The room around the table: dusk through an old iron window grille, paper lanterns, mandarin oranges.
import * as THREE from 'three';
import { canvas, soften, texture } from './faces.js';

const grille = () =>
  canvas(1024, 1024, (g, w, h) => {
    const dusk = g.createLinearGradient(0, 0, 0, h);
    dusk.addColorStop(0, '#5b4a86');
    dusk.addColorStop(0.34, '#d9608a');
    dusk.addColorStop(0.62, '#ff9d5c');
    dusk.addColorStop(0.86, '#ffd98a');
    dusk.addColorStop(1, '#f3b56a');
    g.fillStyle = dusk;
    g.fillRect(0, 0, w, h);
    // Roofs and a coconut palm across the lane.
    g.fillStyle = '#7b4468';
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of [[0, 760], [130, 690], [270, 760], [270, 800], [430, 800], [430, 735], [600, 650], [770, 735], [770, 790], [900, 790], [900, 745], [1024, 700], [1024, 1024]]) g.lineTo(x, y);
    g.fill();
    g.strokeStyle = g.fillStyle = '#6a3a60';
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(846, 800);
    g.quadraticCurveTo(870, 600, 826, 430);
    g.stroke();
    for (let i = 0; i < 9; i++) {
      const a = -2.9 + i * 0.36;
      g.beginPath();
      g.moveTo(826, 430);
      g.quadraticCurveTo(826 + Math.cos(a) * 110, 430 + Math.sin(a) * 120 - 20, 826 + Math.cos(a) * 190, 430 + Math.sin(a) * 90 + 60);
      g.quadraticCurveTo(826 + Math.cos(a) * 100, 430 + Math.sin(a) * 90 + 16, 826, 430);
      g.fill();
    }
    // The grille: the flat iron flowers of 1960s terrace houses.
    g.strokeStyle = '#0a3a38';
    g.lineWidth = 13;
    const s = 204.8;
    for (let y = 0; y < h; y += s)
      for (let x = 0; x < w; x += s) {
        const c = [x + s / 2, y + s / 2];
        g.strokeRect(x, y, s, s);
        g.lineWidth = 9;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.arc(x + (i % 2) * s, y + (i > 1) * s, s * 0.5, 0, 7);
          g.save();
          g.beginPath();
          g.rect(x, y, s, s);
          g.clip();
          g.beginPath();
          g.arc(x + (i % 2) * s, y + (i > 1 ? s : 0), s * 0.5, 0, 7);
          g.stroke();
          g.restore();
        }
        g.beginPath();
        g.arc(...c, s * 0.12, 0, 7);
        g.stroke();
        g.lineWidth = 13;
      }
    g.lineWidth = 34;
    g.strokeRect(0, 0, w, h);
    g.lineWidth = 26;
    g.strokeRect(w / 2, 0, 0.1, h);
  });

export function makeHome() {
  const home = new THREE.Group();
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 150),
    new THREE.MeshBasicMaterial({
      fog: false,
      map: texture(
        canvas(1024, 640, (g, w, h) => {
          g.fillStyle = '#0b4240';
          g.fillRect(0, 0, w, h);
          const glow = g.createRadialGradient(w / 2, h * 0.46, 40, w / 2, h * 0.46, 420);
          glow.addColorStop(0, 'rgb(255 176 110 / 0.75)');
          glow.addColorStop(0.45, 'rgb(190 96 90 / 0.3)');
          glow.addColorStop(1, 'rgb(6 40 38 / 0)');
          g.fillStyle = glow;
          g.fillRect(0, 0, w, h);
        }),
      ),
    }),
  );
  wall.position.set(0, 21, -74);
  const pane = soften(grille(), 2.2);
  const view = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), new THREE.MeshBasicMaterial({ map: texture(pane), fog: false }));
  view.position.set(0, 21, -73);
  home.add(wall, view);

  const paper = texture(
    canvas(512, 256, (g, w, h) => {
      const lit = g.createLinearGradient(0, 0, 0, h);
      lit.addColorStop(0, '#a3161d');
      lit.addColorStop(0.55, '#ff5a3c');
      lit.addColorStop(1, '#c21d22');
      g.fillStyle = lit;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgb(90 0 10 / 0.5)';
      g.lineWidth = 3;
      for (let x = 0; x < w; x += 32) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, h);
        g.stroke();
      }
    }),
  );
  const gold = new THREE.MeshStandardMaterial({ color: 0xf4c542, roughness: 0.4, metalness: 0.3 });
  const lanterns = [];
  for (const [x, y, z, r] of [[-15.5, 27, -34, 5.2], [17, 28.5, -40, 5.2], [-27, 33, -60, 4.6]]) {
    const lantern = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshBasicMaterial({ map: paper, fog: false }));
    ball.scale.y = 0.78;
    lantern.add(ball);
    for (const k of [1, -1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, r * 0.16, 24), gold);
      cap.position.y = k * r * 0.77;
      lantern.add(cap);
    }
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 40), gold);
    string.position.y = 20 + r * 0.77;
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(r * 0.14, r * 1.1, 10), new THREE.MeshBasicMaterial({ color: 0xf4c542 }));
    tassel.position.y = -r * 1.35;
    lantern.add(string, tassel);
    lantern.position.set(x, y, z);
    lantern.userData.phase = x;
    lanterns.push(lantern);
    home.add(lantern);
  }
  /** The window and the lanterns shine by themselves, so they have to be told when the eyes close. */
  home.dim = (d) => {
    const k = 1 - d * 0.88;
    for (const m of [wall.material, view.material, ...lanterns.map((l) => l.children[0].material)]) m.color.setScalar(k);
  };
  home.step = (time) => {
    for (const l of lanterns) l.rotation.z = Math.sin(time * 0.0009 + l.userData.phase) * 0.035;
  };
  return home;
}

export function makeOrange(r = 2.5) {
  const orange = new THREE.Group();
  const pores = texture(
    canvas(256, 256, (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 1700; i++) {
        g.fillStyle = i % 2 ? 'rgb(0 0 0 / 0.25)' : 'rgb(255 255 255 / 0.2)';
        g.beginPath();
        g.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.4, 0, 7);
        g.fill();
      }
    }),
    { srgb: false },
  );
  const skin = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), new THREE.MeshPhysicalMaterial({ color: 0xf58a1f, roughness: 0.42, bumpMap: pores, bumpScale: 1.2, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
  skin.scale.y = 0.86;
  skin.position.y = r * 0.86;
  skin.castShadow = skin.receiveShadow = true;
  orange.add(skin);
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(r * 0.55, r * 0.6, 0, r * 1.5);
  leafShape.quadraticCurveTo(-r * 0.55, r * 0.6, 0, 0);
  const leaf = new THREE.Mesh(new THREE.ShapeGeometry(leafShape, 8), new THREE.MeshStandardMaterial({ color: 0x2e7d3a, roughness: 0.5, side: THREE.DoubleSide }));
  leaf.rotation.set(-1.15, 0.4, 0.5);
  leaf.position.y = r * 1.68;
  leaf.castShadow = true;
  orange.add(leaf);
  return orange;
}
