// Home view: project covers orbiting a wireframe globe, with a rotating
// "IDEAS MADE VISIBLE" text ring. Starts on first visit to home and only
// renders while that view is on screen.
import * as THREE from 'three';

const RING_TEXT = 'IDEAS MADE VISIBLE • ';

function collectProjects() {
    const services = window.portfolioData?.services || [];
    const items = [];
    services.forEach((service, si) => {
        (service.projects || []).forEach((project, pi) => {
            // Prefer a full gallery image over a bare logo; skip video-only work.
            const isImage = (src) => typeof src === 'string' && /\.(webp|jpe?g|png|avif)$/i.test(src);
            const src = [project.poster, project.gallery?.[0], project.cover].find(isImage);
            if (src) items.push({ src, title: project.title, service: service.slug, si, pi });
        });
    });
    return items;
}

// Open the same gallery the Selected Works card opens: its media element
// carries the gallery data and the lightbox listens for clicks on it.
function openProject({ si, pi }) {
    const grid = document.querySelectorAll('#servicesList .visual-grid')[si];
    const media = grid?.children[pi]?.querySelector('img, video');
    if (media) media.click();
    else window.location.hash = 'services';
}

// Latitude and longitude circles. Segments are stored step by step across
// all circles, so growing the draw range traces every line at once.
function makeGlobeLines(radius) {
    const seg = 96;
    const circles = [];
    for (let lat = -75; lat <= 75; lat += 15) {
        const phi = THREE.MathUtils.degToRad(lat);
        const r = Math.cos(phi) * radius;
        const y = Math.sin(phi) * radius;
        circles.push((a) => [Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    for (let lon = 0; lon < 180; lon += 15) {
        const t = THREE.MathUtils.degToRad(lon);
        circles.push((a) => [Math.cos(a) * Math.cos(t) * radius, Math.sin(a) * radius, Math.cos(a) * Math.sin(t) * radius]);
    }
    const points = [];
    for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const b = ((i + 1) / seg) * Math.PI * 2;
        circles.forEach((at, c) => {
            // Alternate direction so lines sweep both ways.
            const [p, q] = c % 2 ? [-a, -b] : [a, b];
            points.push(...at(p), ...at(q));
        });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
    const total = points.length / 3;
    lines.userData.draw = (k) => geo.setDrawRange(0, Math.floor(total * k / 2) * 2);
    return lines;
}

// The ring is a flat text strip bent around the globe. bend(0) is a straight
// line facing the camera with only the centre phrase showing; bend(1) closes
// it into a full ring. The intro animates between the two.
function makeTextRing(radius) {
    const canvas = document.createElement('canvas');
    canvas.width = (window.SITE_LITE || window.matchMedia('(max-width: 768px)').matches) ? 2048 : 4096;
    canvas.height = canvas.width / 16;
    const ctx = canvas.getContext('2d');
    const font = 'Teletactile, "IBM Plex Mono", monospace';
    ctx.font = `${Math.round(canvas.height * 0.59)}px ${font}`;
    ctx.fillStyle = '#f2f2f2';
    ctx.textBaseline = 'middle';
    // Repeat the phrase until it fills the strip so the seam disappears.
    const unit = ctx.measureText(RING_TEXT).width;
    const phrase = ctx.measureText(RING_TEXT.replace(/\s*•\s*$/, '')).width;
    const reps = Math.max(1, Math.round(canvas.width / unit));
    ctx.save();
    ctx.scale(canvas.width / (unit * reps), 1);
    const drawAll = () => {
        for (let i = 0; i < reps; i++) ctx.fillText(RING_TEXT, i * unit, canvas.height / 2);
    };
    // Glow: a wide soft halo, a tighter bright one, then the crisp letters on top.
    const h = canvas.height;
    ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
    ctx.shadowBlur = h * 0.28;
    drawAll();
    ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
    ctx.shadowBlur = h * 0.08;
    drawAll();
    ctx.shadowBlur = 0;
    drawAll();
    ctx.restore();

    // Hand the text to the GPU as a plain image, not the canvas: mobile
    // browsers can wipe a detached canvas while another page is open, and the
    // ring would come back blank when the texture is re-uploaded.
    const img = new Image();
    const tex = new THREE.Texture(img);
    img.onload = () => { tex.needsUpdate = true; };
    img.src = canvas.toDataURL('image/png');
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    // Put the middle of one phrase at the centre of the strip.
    const f = 1 / reps;
    const phraseFrac = (phrase / unit) * f;
    tex.offset.x = Math.floor(reps / 2) * f + phraseFrac / 2 - 0.5;

    const L = Math.PI * 2 * radius;
    const H = radius * 0.32;
    const geo = new THREE.PlaneGeometry(L, H, 360, 1);
    const pos = geo.attributes.position;
    const flatX = Float32Array.from({ length: pos.count }, (_, i) => pos.getX(i));
    const colors = new Float32Array(pos.count * 4).fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    const halfPhrase = (phraseFrac * L) / 2;

    const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, side: THREE.FrontSide, depthWrite: false, vertexColors: true
    });
    const mesh = new THREE.Mesh(geo, mat);

    mesh.userData.phraseWidth = halfPhrase * 2;
    mesh.userData.bend = (k) => {
        const r = radius / Math.max(k, 0.0005);
        for (let i = 0; i < pos.count; i++) {
            const sArc = flatX[i];
            const a = sArc / r;
            pos.setX(i, r * Math.sin(a));
            pos.setZ(i, r * Math.cos(a) - r + radius);
            // While flat, only the centre phrase shows; the rest fades in as it bends.
            const d = Math.abs(sArc) - halfPhrase * 1.08;
            const mask = d <= 0 ? 1 : Math.max(0, 1 - d / (radius * 0.6));
            colors[i * 4 + 3] = mask + (1 - mask) * k;
        }
        pos.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
    };
    mesh.userData.bend(1);
    return mesh;
}

function init(section) {
    const stage = section.querySelector('.archive-stage');
    const label = section.querySelector('.archive-hover');
    const isSmall = window.matchMedia('(max-width: 768px)').matches;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const lite = !!window.SITE_LITE;
    const renderer = new THREE.WebGLRenderer({ antialias: !lite, alpha: true, powerPreference: lite ? 'low-power' : 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, lite ? 1.25 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, isSmall ? 13 : 10.5);

    const world = new THREE.Group();
    scene.add(world);

    const globe = makeGlobeLines(1.9);
    world.add(globe);
    const ring = makeTextRing(2.35);
    scene.add(ring); // spins on its own, against the cards

    // Cards spread evenly over an outer sphere (Fibonacci lattice).
    const projects = collectProjects().slice(0, lite ? (isSmall ? 14 : 24) : (isSmall ? 18 : 40));
    const loader = new THREE.TextureLoader();
    const cards = [];
    const R = 3.7;
    const n = projects.length;
    const golden = Math.PI * (3 - Math.sqrt(5));
    projects.forEach((p, i) => {
        const y = 1 - (i / Math.max(1, n - 1)) * 2;
        const r = Math.sqrt(1 - y * y);
        const theta = golden * i;
        const pos = new THREE.Vector3(Math.cos(theta) * r, y * 0.92, Math.sin(theta) * r).multiplyScalar(R);

        const mat = new THREE.MeshBasicMaterial({ color: 0x222222, side: THREE.DoubleSide, transparent: true });
        const size = isSmall ? 1.05 : 0.9;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.75), mat);
        mesh.position.copy(pos);
        p.target = pos.clone();
        p.delay = 2.3 + (i / n) * 1.1;
        mesh.lookAt(pos.clone().multiplyScalar(2));
        mesh.userData = p;
        world.add(mesh);
        cards.push(mesh);

        // Small copy made for the globe (public/images/globe); the gallery
        // still opens the full-quality file. Falls back to it if missing.
        const thumb = 'public/images/globe/' + p.src.replace(/^projects\//, '').replace(/\.(png|jpe?g|avif)$/i, '.webp');
        const onTex = (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            const aspect = tex.image.width / tex.image.height || 1.33;
            mesh.scale.set(Math.min(1.25, aspect / 1.33), 1, 1);
            mat.map = tex;
                        mat.needsUpdate = true;
        };
        loader.load(thumb, onTex, undefined, () => loader.load(p.src, onTex));
    });

    // Pointer: drag in any direction to spin and tip the globe, click a card to open its work.
    const pointer = new THREE.Vector2(0, 0);
    const ray = new THREE.Raycaster();
    let targetTilt = 0, tilt = 0, spin = 0, velocity = 0;
    let dragging = false, lastX = 0, lastY = 0, moved = 0, hovered = null, tiltVel = 0;

    const setPointer = (e) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };
    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; moved = 0; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
        setPointer(e);
        if (dragging) {
            const dx = e.clientX - lastX;
            const dy = e.clientY - lastY;
            lastX = e.clientX;
            lastY = e.clientY;
            moved += Math.abs(dx) + Math.abs(dy);
            velocity = dx * 0.004;
            tiltVel = dy * 0.004;
        }
    });
    el.addEventListener('pointerup', (e) => {
        dragging = false;
        // Touch has no hover: drop the label once the finger lifts.
        if (e.pointerType !== 'mouse') pointer.set(9, 9);
        if (moved < 6) {
            setPointer(e);
            ray.setFromCamera(pointer, camera);
            const hit = ray.intersectObjects(cards).find((h) => h.object.userData.front > 0.45);
            if (hit) openProject(hit.object.userData);
        }
    });
    el.addEventListener('pointerleave', () => {
        hovered = null;
        pointer.set(9, 9);
        label.classList.remove('is-on');
        document.querySelector('.custom-cursor')?.classList.remove('hover');
    });

    const resize = () => {
        const w = stage.clientWidth, h = stage.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Pull the camera back until the ring fits the width and the cards
        // fit the height, so every screen shape gets the whole scene.
        const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
        const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
        camera.position.z = Math.max(2.45 / Math.sin(halfH), 3.55 / Math.sin(halfV));
        camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(stage);
    resize();

    // Intro: flat title -> globe opens like an eye -> title wraps into the
    // ring -> project cards fly in. Waits for the loading screen to clear.
    const tmp = new THREE.Vector3();
    const ease = (x) => 1 - Math.pow(1 - THREE.MathUtils.clamp(x, 0, 1), 3);
    const INTRO_END = 4.5;
    let introStart = reduceMotion ? -Infinity : null;
    let bent = -1, ringAngle = 0;
    const armIntro = () => {
        if (introStart !== null) return;
        const go = () => { introStart = performance.now() / 1000 + 0.3; };
        if (document.body.classList.contains('page-loaded')) return go();
        const mo = new MutationObserver(() => {
            if (document.body.classList.contains('page-loaded')) { mo.disconnect(); go(); }
        });
        mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    };
    armIntro();

    const setBend = (k) => {
        if (Math.abs(k - bent) < 0.0005) return;
        bent = k;
        ring.userData.bend(k);
        // While flat, shrink the title to fit narrow screens; full size once bent.
        const dist = camera.position.z - 2.35;
        const visible = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
        const fit = Math.min(1, (visible * 0.86) / ring.userData.phraseWidth);
        ring.scale.setScalar(fit + (1 - fit) * k);
    };

    const applyIntro = () => {
        const t = introStart === null ? 0 : performance.now() / 1000 - introStart;
        if (t >= INTRO_END) {
            globe.userData.draw(1);
            ring.material.opacity = 1;
            setBend(1);
            return Infinity;
        }
        // Flat title fades in, globe opens behind it, then the title bends round it.
        ring.material.opacity = ease(t / 0.6);
        globe.userData.draw(ease((t - 0.5) / 1.4));
        const b = THREE.MathUtils.clamp((t - 1.7) / 1.3, 0, 1);
        setBend(b * b * (3 - 2 * b));
        return t;
    };

    let running = false;
    const tick = () => {
        if (!running) return;
        requestAnimationFrame(tick);
        const t = applyIntro();
        const auto = reduceMotion ? 0 : 0.0018;
        if (!dragging) velocity *= 0.94;
        spin += auto + velocity;
        if (!dragging) tiltVel *= 0.92;
        // Tip up and down freely, but stop short of turning upside down.
        targetTilt = THREE.MathUtils.clamp(targetTilt + tiltVel, -1.3, 1.3);
        tilt += (targetTilt - tilt) * 0.2;
        world.rotation.set(tilt, spin, 0);
        // The ring holds still while flat, then picks up its own spin.
        ringAngle -= (auto + velocity) * 1.6 * bent;
        ring.rotation.set(tilt * 0.6 * bent, ringAngle, 0);

        ray.setFromCamera(pointer, camera);
        const hit = ray.intersectObjects(cards).find((h) => h.object.userData.front > 0.45)?.object || null;
        if (hit !== hovered) {
            hovered = hit;
            // Use the site's own cursor when it's on; the native one otherwise.
            const custom = document.body.classList.contains('has-custom-cursor') && document.querySelector('.custom-cursor');
            if (custom) {
                el.style.cursor = '';
                custom.classList.toggle('hover', !!hit);
            } else {
                el.style.cursor = hit ? 'pointer' : 'grab';
            }
            const svc = hit ? hit.userData.service.replace(/[-&]+/g, ' ').toUpperCase() : '';
            label.textContent = hit ? (hit.userData.title ? `${hit.userData.title} // ${svc}` : svc) : '';
            label.classList.toggle('is-on', !!hit);
        }
        cards.forEach((c) => {
            // Fade and darken cards on the far side of the globe.
            c.getWorldPosition(tmp);
            const front = THREE.MathUtils.clamp((tmp.z / R + 1) / 2, 0, 1);
            const k = front * front;
            // During the intro each card flies in from far out.
            const e = t >= INTRO_END ? 1 : ease((t - c.userData.delay) / 0.9);
            c.position.copy(c.userData.target).multiplyScalar(1 + 3 * (1 - e));
            c.visible = e > 0;
            c.material.opacity = (0.08 + 0.92 * k) * e;
            if (c.material.map) c.material.color.setScalar(0.35 + 0.65 * k);
            c.userData.front = front;
            const s = c === hovered ? 1.18 : 1;
            c.scale.y += (s - c.scale.y) * 0.15;
        });
        renderer.render(scene, camera);
    };

    return {
        start() { if (!running) { running = true; resize(); tick(); } },
        stop() { running = false; }
    };
}

const section = document.querySelector('.archive[data-view="home"]');
if (section) {
    let globe = null;
    const sync = (view) => {
        if (view === 'home') {
            globe = globe || init(section);
            globe.start();
        } else if (globe) {
            globe.stop();
        }
    };
    window.addEventListener('viewchange', (e) => sync(e.detail.view));
    sync(document.querySelector('.page-view.is-visible')?.dataset.view);
}
