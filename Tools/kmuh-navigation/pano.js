// 零依賴的 360 全景檢視器（equirectangular，WebGL）。手指或滑鼠拖曳看四周。
// 全景圖放大時只用同一個 canvas 反覆換圖，避免開太多 WebGL context。
(function (root) {
  var VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }';
  // 只在已去識別的全景上收窄粉彩輪廓，取樣跨越 360° 接縫。
  var silhouetteShader = `
    uniform float trim;
    float pastel(vec3 color) {
      vec3 c = color * 255.0;
      float d = min(distance(c, vec3(169,223,241)), distance(c, vec3(175,226,210)));
      d = min(d, distance(c, vec3(244,184,203)));
      d = min(d, distance(c, vec3(229,188,235)));
      d = min(d, distance(c, vec3(248,200,170)));
      return 1.0 - smoothstep(10.0, 24.0, d);
    }
    vec3 sampleAt(vec2 uv) {
      return texture2D(t, vec2(fract(uv.x), uv.y)).rgb;
    }
    vec3 displayColor(vec2 uv) {
      vec3 color = sampleAt(uv);
      if (trim == 0.0 || uv.y < 0.46) return color;
      // 近景拍攝者佔幅較大，遠景保留小型輪廓。
      float nearCamera = smoothstep(0.64, 0.72, uv.y) * step(0.04, color.b - color.r);
      vec2 radius = mix(vec2(trim, trim * 2.2), vec2(0.0045, 0.008), nearCamera);
      vec2 x = vec2(radius.x, 0.0);
      vec2 y = vec2(0.0, radius.y);
      float center = pastel(color);
      if (center < 0.05 && min(min(color.r, color.g), color.b) < 0.42) return color;
      vec3 left = sampleAt(uv - x);
      vec3 right = sampleAt(uv + x);
      vec3 above = sampleAt(uv + y);
      vec3 below = sampleAt(uv - y);
      // 保留細腿、窄小的人物與相鄰剪影。
      vec2 normal = vec2(pastel(right) - pastel(left), pastel(above) - pastel(below));
      if (max(abs(normal.x), abs(normal.y)) < 0.5) return color;
      vec2 inward = abs(normal.x) > 0.5 ? vec2(sign(normal.x), 0.0) : vec2(0.0, sign(normal.y));
      vec2 texel = inward * vec2(0.00048, 0.00096);
      if (center < 0.5 && pastel(sampleAt(uv + texel)) < 0.75) return color;

      // 沿輪廓法線尋找最近的背景，避免重複投影整段櫃台或地磚。
      vec2 delta = inward * radius;
      float strength = 1.0 - smoothstep(0.25, 0.75, pastel(sampleAt(uv - delta)));
      if (strength < 0.05) return color;
      float low = 0.0, high = 1.0;
      for (int i = 0; i < 4; ++i) {
        float mid = (low + high) * 0.5;
        if (pastel(sampleAt(uv - delta * mid)) > 0.4) low = mid;
        else high = mid;
      }
      vec2 edge = uv - delta * high - texel * (2.0 + 2.0 * nearCamera);
      vec3 background = (sampleAt(edge) + sampleAt(edge - texel)) * 0.5;
      // 淺色地板偶爾接近粉彩色，近景改用外側一小段的平均色。
      if (nearCamera > 0.1) {
        vec3 outer = (sampleAt(edge - texel * 2.0) + sampleAt(edge - texel * 3.0)) * 0.5;
        background = mix(background, outer, nearCamera * 0.5);
        return mix(color, background, strength);
      }
      return mix(color, background, strength * (1.0 - pastel(background)));
    }
  `;
  var FS = [
    'precision highp float; varying vec2 v; uniform sampler2D t;',
    'uniform float yaw, pitch, tanf, aspect;',
    silhouetteShader,
    'void main(){',
    '  vec3 d = normalize(vec3(v.x * aspect * tanf, v.y * tanf, 1.0));',
    '  float cp = cos(pitch), sp = sin(pitch);',
    '  d = vec3(d.x, d.y * cp + d.z * sp, -d.y * sp + d.z * cp);',
    '  float cy = cos(yaw), sy = sin(yaw);',
    '  d = vec3(d.x * cy + d.z * sy, d.y, -d.x * sy + d.z * cy);',
    '  float lon = atan(d.x, d.z); float lat = asin(clamp(d.y, -1.0, 1.0));',
    '  gl_FragColor = vec4(displayColor(vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.14159265)), 1.0);',
    '}'
  ].join('\n');

  // 往下看會看到拍攝者，所以限制最低俯角
  var MIN_PITCH = -22 * Math.PI / 180, MAX_PITCH = 60 * Math.PI / 180;
  var shared = null;

  function create() {
    var canvas = document.createElement('canvas');
    canvas.className = 'pano-canvas';
    canvas.setAttribute('role', 'img');
    var gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {};
    ['yaw', 'pitch', 'tanf', 'aspect', 't', 'trim'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
    var tex = gl.createTexture();
    var st = { yaw: 0, pitch: 0, fov: 95 * Math.PI / 180, ready: false, dirty: true, token: 0 };
    var onState = null, frameCb = null;

    function resize() {
      var r = canvas.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; st.dirty = true; }
    }
    function draw() {
      if (st.dirty && st.ready) {
        resize();
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(U.yaw, st.yaw);
        gl.uniform1f(U.pitch, st.pitch);
        gl.uniform1f(U.tanf, Math.tan(st.fov / 2));
        gl.uniform1f(U.aspect, canvas.width / canvas.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        st.dirty = false;
        if (frameCb) frameCb();
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
    if (window.ResizeObserver) new ResizeObserver(function () { st.dirty = true; }).observe(canvas);

    // 拖曳
    var drag = null;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var k = st.fov / canvas.getBoundingClientRect().height;
      st.yaw -= (e.clientX - drag.x) * k;
      st.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, st.pitch + (e.clientY - drag.y) * k));
      drag.x = e.clientX; drag.y = e.clientY; st.dirty = true;
      if (onState) onState('moved');
    });
    function end() { drag = null; }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (onState) onState('moved');
      st.fov = Math.max(55, Math.min(105, st.fov * 180 / Math.PI + e.deltaY * 0.05)) * Math.PI / 180; st.dirty = true;
    }, { passive: false });
    // 鍵盤（無障礙）：方向鍵
    canvas.tabIndex = 0;
    canvas.addEventListener('keydown', function (e) {
      var s = 0.15;
      if (e.key === 'ArrowLeft') st.yaw -= s; else if (e.key === 'ArrowRight') st.yaw += s;
      else if (e.key === 'ArrowUp') st.pitch = Math.min(MAX_PITCH, st.pitch + s);
      else if (e.key === 'ArrowDown') st.pitch = Math.max(MIN_PITCH, st.pitch - s);
      else return;
      e.preventDefault(); st.dirty = true;
      if (onState) onState('moved');
    });

    function resetView(yawDeg, pitchDeg) {
      st.yaw = (yawDeg || 0) * Math.PI / 180;
      st.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, (pitchDeg || 0) * Math.PI / 180));
      st.fov = 95 * Math.PI / 180;
      st.dirty = true;
    }
    return {
      el: canvas,
      resetView: resetView,
      // 換圖；yawDeg 為起始水平角度（0 = 相機正面）
      setImage: function (url, yawDeg, cb, pitchDeg) {
        var token = ++st.token;
        st.ready = false;
        resetView(yawDeg, pitchDeg);
        var img = new Image();
        img.onload = function () {
          if (token !== st.token) return;
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.uniform1i(U.t, 0);
          var masked = /p\d+-(lobby|corridor|hall|junction|elevators|qichuan)\.jpg$/.test(url);
          var tight = /p(05|08|22)-/.test(url);
          gl.uniform1f(U.trim, masked ? (tight ? 0.001 : 0.00165) : 0);
          st.ready = true; st.dirty = true;
          if (cb) cb(null);
        };
        img.onerror = function () { if (token === st.token && cb) cb(new Error('load')); };
        img.src = url;
      },
      onMove: function (fn) { onState = fn; },
      // 每次重畫後呼叫（用來更新 AR 箭頭的位置）
      onFrame: function (fn) { frameCb = fn; st.dirty = true; },
      // 把世界方向（水平角、俯仰角，度）投影到畫面；回傳 { front, x, y, side }（x、y 為 canvas 的 CSS 像素；side：-1 在左、1 在右）
      project: function (yawDeg, pitchDeg) {
        var ty = yawDeg * Math.PI / 180, tp = (pitchDeg || 0) * Math.PI / 180;
        return this.projectVec(Math.cos(tp) * Math.sin(ty), Math.sin(tp), Math.cos(tp) * Math.cos(ty));
      },
      // 世界座標向量（x 右、y 上、z 前＝yaw 0）投影到畫面
      projectVec: function (x, y, z) {
        var L = Math.sqrt(x * x + y * y + z * z) || 1; x /= L; y /= L; z /= L;
        var cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
        var x1 = x * cy - z * sy, z1 = x * sy + z * cy;          // 反向轉水平視角
        var y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;         // 反向轉俯仰
        var w = canvas.clientWidth, h = canvas.clientHeight, t = Math.tan(st.fov / 2);
        if (z2 <= 0.05) return { front: false, side: x1 < 0 ? -1 : 1 };
        var nx = x1 / (z2 * (w / h) * t), ny = y2 / (z2 * t);
        return { front: true, x: (nx * 0.5 + 0.5) * w, y: (0.5 - ny * 0.5) * h, side: nx < 0 ? -1 : 1 };
      },
      getYaw: function () { return Math.round(((st.yaw * 180 / Math.PI) % 360 + 540) % 360 - 180); },
      state: st
    };
  }

  root.KMUH_PANO = {
    get: function () { if (shared === null) shared = create() || false; return shared || null; }
  };
})(this);
