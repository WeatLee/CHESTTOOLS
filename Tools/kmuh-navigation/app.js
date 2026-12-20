(function () {
  var D = window.KMUH_DATA, R = window.KMUH_ROUTER, P = window.KMUH_PANO;
  var app = document.getElementById('app');
  var nodes = {};
  D.nodes.forEach(function (n) { nodes[n.id] = n; });
  document.getElementById('disclaimer').textContent = D.disclaimer;

  var rafId = 0;
  var cardObserver;
  var hintShown = false;
  var lastAdvance = -Infinity;
  function disconnectStage() {
    if (cardObserver) cardObserver.disconnect();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }
  var state = { screen: 'start', from: null, to: null, route: null, steps: null, i: 0 };

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(label, cls, onClick, sub) {
    var b = h('button', 'btn ' + (cls || ''));
    b.type = 'button';
    var span = h('span');
    span.appendChild(document.createTextNode(label));
    if (sub) span.appendChild(h('span', 'sub', sub));
    b.appendChild(span);
    b.addEventListener('click', onClick);
    return b;
  }
  function panoUrl(id) { return 'photos/pano/' + id + '.jpg'; }
  function thumbUrl(id) { return 'photos/thumb/' + id + '.jpg'; }

  // 自畫圖示（表情符號在部分 Windows 上會顯示成叉叉）；內容全是固定字串
  var ARROW_PATH = '<path d="M50 12 L82 48 L62 48 L62 88 L38 88 L38 48 L18 48 Z" fill="currentColor"/>';
  var ELEV_BOX = '<rect x="14" y="10" width="72" height="80" rx="6" fill="none" stroke="currentColor" stroke-width="7"/><line x1="50" y1="10" x2="50" y2="90" stroke="currentColor" stroke-width="5"/>';
  var ICONS = {
    straight: ARROW_PATH,
    left: '<g transform="rotate(-90 50 50)">' + ARROW_PATH + '</g>',
    right: '<g transform="rotate(90 50 50)">' + ARROW_PATH + '</g>',
    up: ELEV_BOX + '<path d="M32 40 L25 52 L39 52 Z M68 40 L61 52 L75 52 Z" fill="currentColor"/>',
    down: ELEV_BOX + '<path d="M25 60 L39 60 L32 72 Z M61 60 L75 60 L68 72 Z" fill="currentColor"/>'
  };
  var ICON_LABEL = { straight: '往前', left: '向左', right: '向右', up: '搭電梯上樓', down: '搭電梯下樓' };
  function dirIcon(dir) {
    var d = h('div', 'arrow');
    if (ICONS[dir]) {
      d.innerHTML = '<svg viewBox="0 0 100 100" role="img" aria-label="' + ICON_LABEL[dir] + '">' + ICONS[dir] + '</svg>';
    } else {
      d.classList.add('plainicon'); d.textContent = '🚶';
    }
    return d;
  }

  // 校正模式（?calibrate=1）：把畫面拖到「該往哪走」的方向，按鈕存下來；存在這個瀏覽器的 localStorage
  var CAL = /[?&]calibrate=1/.test(location.search);
  function calLoad() { try { return JSON.parse(localStorage.getItem('kmuh-yaw') || '{}'); } catch (e) { return {}; } }
  function calSave(o) { try { localStorage.setItem('kmuh-yaw', JSON.stringify(o)); } catch (e) {} }
  // 該步驟要走的方向（度）；沒有就回傳 null（不顯示 AR 箭頭）
  function stepYaw(s) {
    if (CAL) { var c = calLoad(); var k = s.from + '>' + s.to; if (c[k] != null) return c[k]; }
    return s.yaw == null ? null : s.yaw;
  }

  // 9:16 全螢幕：360 照片當背景，上方是說明、下方是按鈕，AR 箭頭疊在照片上
  // 路徑 → 地面上的點列（x 右、z 前，單位公尺），轉角用圓弧；pointAt 回傳該距離的位置與左右法線
  function buildPath(yawDeg, legs) {
    var psi = yawDeg * Math.PI / 180, pts = [{ x: 0, z: 0 }];
    legs.forEach(function (lg) {
      var l = pts[pts.length - 1];
      pts.push({ x: l.x + Math.sin(psi) * lg[0], z: l.z + Math.cos(psi) * lg[0] });
      psi += (lg[1] || 0) * Math.PI / 180;
    });
    var out = [pts[0]], arcIdx = [];
    for (var i = 1; i < pts.length - 1; i++) {
      var a = pts[i - 1], c = pts[i], b = pts[i + 1];
      var la = Math.hypot(c.x - a.x, c.z - a.z), lb = Math.hypot(b.x - c.x, b.z - c.z), r = Math.min(0.18, la / 2, lb / 2);
      var p0 = { x: c.x - (c.x - a.x) / la * r, z: c.z - (c.z - a.z) / la * r }, p1 = { x: c.x + (b.x - c.x) / lb * r, z: c.z + (b.z - c.z) / lb * r };
      arcIdx.push(out.length);   // 轉彎圓弧從這個點開始
      for (var t = 0; t <= 1.0001; t += 0.125) {
        out.push({ x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x, z: (1 - t) * (1 - t) * p0.z + 2 * (1 - t) * t * c.z + t * t * p1.z });
      }
    }
    out.push(pts[pts.length - 1]);
    var cum = [0];
    for (var j = 1; j < out.length; j++) cum.push(cum[j - 1] + Math.hypot(out[j].x - out[j - 1].x, out[j].z - out[j - 1].z));
    return { psi0: yawDeg * Math.PI / 180, pts: out, cum: cum, total: cum[cum.length - 1], firstArc: arcIdx.length ? cum[arcIdx[0]] : null };
  }
  function pointAt(path, s) {
    s = Math.max(0, Math.min(path.total, s));
    var i = 1; while (i < path.cum.length - 1 && path.cum[i] < s) i++;
    var a = path.pts[i - 1], b = path.pts[i], seg = (path.cum[i] - path.cum[i - 1]) || 1, t = (s - path.cum[i - 1]) / seg;
    var dx = (b.x - a.x) / seg, dz = (b.z - a.z) / seg;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, n: { x: dz, z: -dx } };   // 法線指向行進方向的右邊
  }

  function createReferenceRoute(pano, svg, route, index) {
    var ns = svg.namespaceURI;
    function add(tag, cls, parent) {
      var element = document.createElementNS(ns, tag);
      if (cls) element.setAttribute('class', cls);
      parent.appendChild(element);
      return element;
    }
    function mix(a, b, distance) { return [a[0] + b[0] * distance, a[1] + b[1] * distance]; }
    function edge(a, b) {
      var dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      return { start: a, length: length, forward: [dx / length, dz / length], normal: [-dz / length, dx / length] };
    }
    function project(q) { return pano.projectVec(q[0], -1.7, q[1]); }
    function screenPoints(points) {
      return points.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
    }
    function visibleEdge(a, b, aFront) {
      // Retain the visible part if the camera rotates across one end of the strip.
      for (var i = 0; i < 12; i++) {
        var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (project(mid).front === aFront) a = mid; else b = mid;
      }
      return project(aFront ? a : b);
    }
    function polygon(element, points) {
      var screen = points.map(project), clipped = [];
      screen.forEach(function (p, i) {
        var j = (i + 1) % points.length;
        if (p.front) clipped.push(p);
        if (p.front !== screen[j].front) clipped.push(visibleEdge(points[i], points[j], p.front));
      });
      element.style.display = clipped.length >= 3 ? '' : 'none';
      if (clipped.length >= 3) element.setAttribute('points', screenPoints(clipped));
    }

    var group = add('g', null, svg);
    var floor = add('g', null, group);
    var occluders = route.occlusion || [];
    var cuts = [];
    if (occluders.length) {
      var mask = add('mask', null, svg.firstChild);
      var maskId = 'reference-floor-mask-' + index;
      mask.setAttribute('id', maskId);
      mask.setAttribute('maskUnits', 'userSpaceOnUse');
      mask.setAttribute('x', '-10000'); mask.setAttribute('y', '-10000');
      mask.setAttribute('width', '20000'); mask.setAttribute('height', '20000');
      mask.innerHTML = '<rect x="-10000" y="-10000" width="20000" height="20000" fill="white"/>';
      cuts = occluders.map(function () {
        var cut = add('polygon', null, mask);
        cut.setAttribute('fill', 'black');
        return cut;
      });
      floor.setAttribute('mask', 'url(#' + maskId + ')');
    }
    var endpoints = route.points;
    var last = edge(endpoints[endpoints.length - 2], endpoints[endpoints.length - 1]);
    var neck = mix(endpoints[endpoints.length - 1], last.forward, -Math.min(.42, last.length * .28));
    var shaft = endpoints.slice(0, -1).concat([neck]);
    var widthScale = route.widthScale || 1;
    var roundCorner = route.cornerTrim > 0 && shaft.length === 3;
    if (roundCorner) {
      var corner = shaft[1];
      var entry = edge(shaft[0], corner), exit = edge(corner, neck);
      var trim = Math.min(route.cornerTrim, entry.length / 2, exit.length / 2);
      var bendStart = mix(corner, entry.forward, -trim);
      var bendEnd = mix(corner, exit.forward, trim);
      // Sample a curve tangent to both straight legs on the floor plane.
      var bend = Array.from({ length: 9 }, function (_, i) {
        var t = i / 8, s = 1 - t;
        return [
          s * s * bendStart[0] + 2 * s * t * corner[0] + t * t * bendEnd[0],
          s * s * bendStart[1] + 2 * s * t * corner[1] + t * t * bendEnd[1]
        ];
      });
      shaft = [shaft[0]].concat(bend, [neck]);
    }
    var length = 0;
    var legs = shaft.slice(1).map(function (point, i) {
      var leg = edge(shaft[i], point);
      leg.offset = length;
      length += leg.length;
      return leg;
    });
    var rails = shaft.map(function (point, i) {
      var before = legs[Math.max(0, i - 1)].normal;
      var after = legs[Math.min(i, legs.length - 1)].normal;
      var dot = before[0] * after[0] + before[1] * after[1];
      var width = (i === 0 && !route.startOffset ? .045 : .083) * widthScale / Math.max(.62, 1 + dot);
      var norm = [before[0] + after[0], before[1] + after[1]];
      return [mix(point, norm, width), mix(point, norm, -width)];
    });
    var tape = roundCorner
      ? [add('polygon', 'ar-reference-tape', floor)]
      : legs.map(function () { return add('polygon', 'ar-reference-tape', floor); });
    var ribbon = roundCorner && rails.map(function (rail) { return rail[0]; }).concat(
      rails.slice().reverse().map(function (rail) { return rail[1]; })
    );
    var tip = endpoints[endpoints.length - 1];
    var arrow = add('polygon', 'ar-reference-arrow', floor);
    var dashes = [];
    for (var j = 0; j < Math.ceil(length / .65) + 2 * legs.length; j++) {
      dashes.push(add('polygon', 'ar-reference-dash', floor));
    }
    var cue = null;
    if (route.turnCue) {
      cue = add('g', 'ar-reference-turn', group);
      for (var i = 0; i < 3; i++) {
        var pointer = add('path', 'ar-reference-chevron', cue);
        pointer.setAttribute('d', 'M8,-18H-5L-20,0L-5,18H8L-7,0Z');
        var side = route.turnCue === 'right' ? -1 : 1;
        pointer.setAttribute('transform', 'translate(' + (-i * 21 * side) + ',0) scale(' + side + ',1)');
        pointer.style.animationDelay = (side === -1 ? i : 2 - i) * 0.22 + 's';
      }
    }
    return function (w, height, top, bottom, motion) {
      if (roundCorner) {
        polygon(tape[0], ribbon);
      } else {
        for (var i = 0; i < tape.length; i++) {
          polygon(tape[i], [rails[i][0], rails[i + 1][0], rails[i + 1][1], rails[i][1]]);
        }
      }
      polygon(arrow, [mix(neck, last.normal, .18 * widthScale), tip, mix(neck, last.normal, -.18 * widthScale)]);
      cuts.forEach(function (cut, i) {
        var screen = occluders[i].map(function (p) { return pano.project(p[0], p[1]); });
        cut.setAttribute('points', screen.every(function (p) { return p.front; }) ? screenPoints(screen) : '');
      });
      var count = 0;
      legs.forEach(function (leg, i) {
        if (roundCorner && i > 0 && i < legs.length - 1) return;
        var width = (i === 0 ? .019 : .032) * widthScale;
        var phase = motion - leg.offset - (route.startOffset || 0);
        for (var start = phase - Math.ceil(phase / .65) * .65; start < leg.length; start += .65) {
          var a = Math.max(.02, start), b = Math.min(leg.length - .04, start + .23);
          if (b <= a) continue;
          var p = mix(leg.start, leg.forward, a), q = mix(leg.start, leg.forward, b);
          polygon(dashes[count++], [mix(p, leg.normal, width), mix(q, leg.normal, width),
            mix(q, leg.normal, -width), mix(p, leg.normal, -width)]);
        }
      });
      for (; count < dashes.length; count++) dashes[count].style.display = 'none';
      if (cue) {
        var turn = project(endpoints[1]), scale = Math.min(1, height / 790);
        var cy = turn.y - (34 + (route.turnLift || 0)) * scale;
        var visible = turn.front && turn.x > 64 * scale && turn.x < w - 21 * scale &&
          cy - 19 * scale > top && cy + 19 * scale < bottom;
        cue.style.display = visible ? '' : 'none';
        if (visible) cue.setAttribute('transform', 'translate(' + (turn.x - 6 * scale) + ',' + cy + ') scale(' + scale + ')');
      }
    };
  }

  function stage(o) {
    disconnectStage();
    app.replaceChildren();
    var st = h('div', 'stage ' + state.screen);
    var pv = h('div', 'stage-pano');
    var pano = P && P.get();
    var top = h('div', 'stage-top'), bottom = h('div', 'stage-bottom');
    if (o.top) top.appendChild(o.top);
    if (o.bottom) bottom.appendChild(o.bottom);
    var ar = h('div', 'ar'), edge = h('div', 'ar-edge');
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ar-floor');
    // 路線（粗線、短線、箭頭）放在一個群組裡，用遮罩讓它在接近地平線處淡出，才不會蓋住遠處的牆、門、招牌
    var defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = '<linearGradient id="arfade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><mask id="armask" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="6000" height="6000"><rect x="-2000" y="-2000" width="6000" height="6000" fill="url(#arfade)"/></mask>';
    var fadeGrad = defs.firstChild, g = document.createElementNS(NS, 'g'); g.setAttribute('mask', 'url(#armask)');
    svg.appendChild(defs); svg.appendChild(g);
    edge.hidden = true;
    ar.appendChild(svg); ar.appendChild(edge);
    var note = h('div', 'photo-note', '載入照片中…');

    if (o.photo && pano) {
      pv.appendChild(pano.el);
      pano.el.setAttribute('aria-label', o.caption || '現場 360 度照片');
      // 地板指示線（像醫院地上貼的彩色導引線）：一條窄窄的實心膠帶，轉角是直角，線上印著小箭頭；
      // 有目的地時，終點貼一塊印了字的地貼。路徑 = 從相機正下方出發，朝 o.target 方向走 dist 公尺，轉 turn 度（右轉為正），再走下一段……
      // 地面高度 = 相機下方 EYE 公尺；EYE 是估計的拍攝高度。
      var EYE = 1.7, NEAR = 0.9, HALF = 0.13, ARR_GAP = 1.1, AL = 0.55, PW = 1.1, PL = 0.55;
      var legs = (o.path && o.path.length) ? o.path : [[7, 0]];
      var path = buildPath(o.target == null ? 0 : o.target, legs);
      svg.classList.add('tape');
      var ribbon = document.createElementNS(NS, 'polygon'); ribbon.setAttribute('class', 'ar-line');
      g.appendChild(ribbon);
      var referenceRoutes = (o.floorRoutes || []).map(function (route, index) {
        return createReferenceRoute(pano, svg, route, index);
      });
      var routePhase = 0;
      var landmarks = (o.landmarks || []).map(function (place, index) {
        var pin = document.createElementNS(NS, 'g');
        pin.setAttribute('class', 'ar-landmark');
        var title = document.createElementNS(NS, 'title');
        var canOpen = place.nextReference && o.onLandmark;
        var label = landmarkLabel(place) + (canOpen ? ' ›' : '');
        var lines = place.labelLines ? place.labelLines.map(function (l, i, arr) { return i === arr.length - 1 && canOpen ? l + ' ›' : l; }) : null;
        var width = place.roomNumber ? 44 : (lines ? Math.max.apply(null, lines.map(function (l) { return l.length; })) * 24 + 32 : label.length * 24 + 32);
        function openNext() { o.onLandmark(place); }
        function bindTap(element) {
          var start;
          element.addEventListener('pointerdown', function (e) { start = [e.clientX, e.clientY]; });
          element.addEventListener('click', function (e) {
            if (e.detail && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) return;
            openNext();
          });
        }
        if (canOpen) {
          pin.classList.add('ar-landmark-link');
          pin.setAttribute('role', 'button');
          pin.setAttribute('tabindex', '0');
          pin.setAttribute('aria-label', place.label + '，切換全景');
          bindTap(pin);
          pin.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openNext();
            }
          });
        }
        title.textContent = label;
        var symbol = '';
        if (place.turnMarker === 'right') {
          var arrows = '';
          for (var i = 0; i < 3; i++) {
            arrows += '<path class="ar-reference-chevron" d="M8,-18H-5L-20,0L-5,18H8L-7,0Z" transform="translate(' + (-20 - i * 22) + ',' + (-48 - (place.turnLift || 0)) + ') scale(-1,1)" style="animation-delay:' + ((2 - i) * 0.22) + 's"/>';
          }
          symbol = '<g class="ar-reference-turn">' + arrows + '</g>';
        } else if (!place.labelOnly) {
          symbol = '<ellipse class="anchor" rx="13" ry="' + (place.ground ? '5' : '9') + '"/><g class="beacon"><path d="M-7 -62 Q-7 -69 0 -69 Q7 -69 7 -62 L5 -35 Q5 -30 0 -30 Q-5 -30 -5 -35Z"/><circle cy="-19" r="6"/></g>';
        }
        pin.innerHTML = symbol + '<rect class="name-bg" y="-129" height="42" rx="10"/><text class="name" y="-100" text-anchor="middle"></text>';
        if (place.beaconLift && pin.querySelector('.beacon')) {
          var raised = document.createElementNS(NS, 'g');
          raised.setAttribute('transform', 'translate(0,' + (-place.beaconLift) + ')');
          var beacon = pin.querySelector('.beacon');
          pin.insertBefore(raised, beacon);
          raised.appendChild(beacon);
        }
        var box = pin.querySelector('rect');
        box.setAttribute('x', -width / 2);
        box.setAttribute('width', width);
        var lift = place.labelLift || 0;
        var labelTop = place.roomNumber ? -21 : -129 - lift;
        box.setAttribute('y', labelTop);
        if (place.roomNumber) box.setAttribute('rx', '20');
        var text = pin.querySelector('text');
        text.setAttribute('y', labelTop + 29);
        var tspans = [];
        if (lines) {
          // 多行標籤：框往上加高，底邊位置不變
          lines.forEach(function (l) { var ts = document.createElementNS(NS, 'tspan'); ts.textContent = l; text.appendChild(ts); tspans.push(ts); });
          box.setAttribute('height', 42 + 30 * (lines.length - 1));
        } else text.textContent = place.roomNumber || label;
        var cutout = null;
        if (place.turnMarker && place.turnOcclusion) {
          var mask = document.createElementNS(NS, 'mask');
          var id = 'landmark-turn-mask-' + index;
          mask.setAttribute('id', id);
          mask.setAttribute('maskUnits', 'userSpaceOnUse');
          mask.setAttribute('x', '-150');
          mask.setAttribute('y', '-150');
          mask.setAttribute('width', '300');
          mask.setAttribute('height', '300');
          mask.innerHTML = '<rect x="-150" y="-150" width="300" height="300" fill="white"/>';
          cutout = document.createElementNS(NS, 'polygon');
          cutout.setAttribute('fill', 'black');
          mask.appendChild(cutout);
          defs.appendChild(mask);
          pin.querySelector('.ar-reference-turn').setAttribute('mask', 'url(#' + id + ')');
        }
        var wallArrows = [], wallCuts = [];
        if (place.wallArrows) {
          // Fixed angular vertices keep these arrows aligned with the wall as the view rotates.
          var wall = document.createElementNS(NS, 'g');
          wall.setAttribute('class', 'ar-reference-turn');
          wall.setAttribute('aria-hidden', 'true');
          if (place.arrowOcclusion) {
            // 人物遮罩：箭頭在人的後方（依全景角度投影，隨視角移動）
            var wmask = document.createElementNS(NS, 'mask'), wid = 'wall-mask-' + index;
            wmask.setAttribute('id', wid); wmask.setAttribute('maskUnits', 'userSpaceOnUse');
            wmask.setAttribute('x', '-2000'); wmask.setAttribute('y', '-2000'); wmask.setAttribute('width', '6000'); wmask.setAttribute('height', '6000');
            wmask.innerHTML = '<rect x="-2000" y="-2000" width="6000" height="6000" fill="white"/>';
            wallCuts = place.arrowOcclusion.map(function (poly) {
              var cut = document.createElementNS(NS, 'polygon'); cut.setAttribute('fill', 'black'); wmask.appendChild(cut); return { el: cut, poly: poly };
            });
            defs.appendChild(wmask); wall.setAttribute('mask', 'url(#' + wid + ')');
          }
          wallArrows = place.wallArrows.map(function (vertices) {
            var polygon = document.createElementNS(NS, 'polygon');
            polygon.setAttribute('class', 'ar-reference-chevron');
            wall.appendChild(polygon);
            return { polygon: polygon, vertices: vertices };
          });
          var goesRight = place.direction !== 'left';
          var byYaw = wallArrows.map(function (w) { return { w: w, c: w.vertices.reduce(function (s, v) { return s + v[0]; }, 0) / w.vertices.length }; });
          byYaw.sort(function (p, q) { return goesRight ? p.c - q.c : q.c - p.c; });
          byYaw.forEach(function (it, rank) { it.w.polygon.style.animationDelay = (rank * 0.22) + 's'; });
          svg.appendChild(wall);
        }
        if (canOpen) {
          var hit = document.createElementNS(NS, 'rect');
          hit.setAttribute('fill', 'transparent');
          hit.setAttribute('width', width);
          // 擴大的觸控區放在所有可見標籤下方，避免攔截相鄰地標。
          hit.setAttribute('pointer-events', 'all');
          hit.style.cursor = 'pointer';
          bindTap(hit);
          svg.insertBefore(hit, svg.firstChild);
        }
        pin.prepend(title);
        svg.appendChild(pin);
        return { place: place, pin: pin, hit: hit, box: box, text: text, canOpen: canOpen, halfWidth: width / 2, labelTop: labelTop, cutout: cutout, wallArrows: wallArrows, wallCuts: wallCuts, tspans: tspans };
      });
      var mark = null, plate = null, plateTxt = null;
      if (o.mark) {
        mark = document.createElementNS(NS, 'g'); mark.setAttribute('class', 'ar-mark');
        var lab = o.mark[2] || '', bw = lab.length * 26 + 36;
        mark.innerHTML = '<rect class="lab" x="' + (-bw / 2) + '" y="-76" width="' + bw + '" height="42" rx="12"/><text y="-46" text-anchor="middle"></text><circle class="pulse" r="12"/><circle class="ring" r="13"/><circle class="core" r="6"/>';
        mark.querySelector('text').textContent = lab;
        svg.appendChild(mark);
        plate = document.createElementNS(NS, 'g'); plate.setAttribute('class', 'ar-plate');
        plate.innerHTML = '<rect x="0" y="0" width="' + (PW * 100) + '" height="' + (PL * 100) + '" rx="6"/><text x="' + (PW * 50) + '" y="' + (PL * 100 * 0.72) + '" text-anchor="middle" font-size="' + Math.min(34, PW * 100 / Math.max(2, lab.length) * 0.95) + '"></text>';
        plateTxt = plate.querySelector('text'); plateTxt.textContent = lab;
        g.appendChild(plate);
      }
      var tEnd = o.mark ? Math.max(NEAR + 0.4, path.total - PW * 0.5) : Math.max(NEAR + 0.5, path.total - AL);
      var arrow = document.createElementNS(NS, 'polygon'); arrow.setAttribute('class', 'ar-line'); g.appendChild(arrow);
      var prints = [];
      for (var k = 0; k < Math.ceil(path.total / ARR_GAP) + 1; k++) {
        var pg = document.createElementNS(NS, 'polygon'); pg.setAttribute('class', 'ar-print'); g.appendChild(pg); prints.push(pg);
      }
      function proj(p, off, nrm) { return pano.projectVec(p.x + nrm.x * off, -EYE, p.z + nrm.z * off); }
      function fmt(p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }
      var update = function () {
        var w = pv.clientWidth, hh = pv.clientHeight;
        var sideLayout = pv.offsetLeft > 0;
        var zt = sideLayout ? 6 : top.offsetTop + top.offsetHeight + 6;
        var zb = o.bottom && !sideLayout && bottom.offsetHeight ? bottom.offsetTop - 6 : hh - 8;
        svg.setAttribute('viewBox', '0 0 ' + w + ' ' + hh);
        if (o.target == null) {
          svg.style.display = landmarks.length || referenceRoutes.length ? '' : 'none';
          edge.hidden = true;
          referenceRoutes.forEach(function (draw) { draw(w, hh, zt, zb, routePhase); });
          var scale = Math.min(1, Math.max(0.58, (hh - 2 * zt) / 380));
          landmarks.forEach(function (item) {
            item.wallArrows.forEach(function (arrow) {
              var corners = arrow.vertices.map(function (vertex) { return pano.project(vertex[0], vertex[1]); });
              var inFront = corners.every(function (corner) { return corner.front; });
              arrow.polygon.style.display = inFront ? '' : 'none';
              if (inFront) arrow.polygon.setAttribute('points', corners.map(fmt).join(' '));
            });
            item.wallCuts.forEach(function (cut) {
              var pts = cut.poly.map(function (v) { return pano.project(v[0], v[1]); });
              cut.el.setAttribute('points', pts.every(function (q) { return q.front; }) ? pts.map(fmt).join(' ') : '');
            });
            var p = pano.project(item.place.yaw, item.place.pitch);
            var size = Math.min(scale * (item.place.size || 1), (w - 16) / (2 * item.halfWidth));
            var halfWidth = item.halfWidth * size;
            var labelY = item.labelTop;
            var liftToFit = item.canOpen && item.place.labelOnly;
            var visible = p.front && p.x >= 8 && p.x <= w - 8 &&
              (liftToFit ? p.y >= 0 && p.y <= hh && zb - zt >= 50 * size :
                p.y + labelY * size >= zt && p.y + 12 * size <= zb);
            item.pin.style.display = visible ? '' : 'none';
            if (item.hit) item.hit.style.display = visible ? '' : 'none';
            if (visible) {
              item.pin.setAttribute('transform', 'translate(' + fmt(p) + ') scale(' + size + ')');
              // Move only the label to fit, leaving beacons and wall arrows anchored.
              var center = Math.max(halfWidth + 8, Math.min(w - halfWidth - 8, p.x));
              var labelOffset = (center - p.x) / size;
              if (liftToFit) {
                var labelTop = Math.max(zt + 4, Math.min(zb - 42 * size - 4, p.y + labelY * size));
                labelY = (labelTop - p.y) / size;
              }
              if (item.hit) {
                item.hit.setAttribute('transform', item.pin.getAttribute('transform'));
                var hitHeight = Math.max(42, 48 / size);
                item.hit.setAttribute('height', hitHeight);
                item.hit.setAttribute('x', labelOffset - item.halfWidth);
                item.hit.setAttribute('y', labelY + 21 - hitHeight / 2);
              }
              var extra = item.tspans.length > 1 ? 30 * (item.tspans.length - 1) : 0;
              item.box.setAttribute('x', labelOffset - item.halfWidth);
              item.box.setAttribute('y', labelY - extra);
              item.text.setAttribute('x', labelOffset);
              item.text.setAttribute('y', labelY + 29);
              item.tspans.forEach(function (ts, i) { ts.setAttribute('x', labelOffset); ts.setAttribute('y', labelY + 29 - extra + 30 * i); });
              if (item.cutout) {
                var contour = item.place.turnOcclusion.map(function (point) { return pano.project(point[0], point[1]); });
                var points = contour.every(function (q) { return q.front; }) ? contour.map(function (q) {
                  return ((q.x - p.x) / size).toFixed(1) + ',' + ((q.y - p.y) / size).toFixed(1);
                }).join(' ') : '';
                item.cutout.setAttribute('points', points);
              }
            }
          });
          return;
        }
        // 地平線在畫面上的高度：路線從地平線往下 ~30% 畫面高度之間由透明漸變到不透明
        var hz = pano.projectVec(Math.sin(path.psi0), 0, Math.cos(path.psi0));
        if (hz.front) { fadeGrad.setAttribute('y1', (hz.y + 0.02 * hh).toFixed(1)); fadeGrad.setAttribute('y2', (hz.y + 0.30 * hh).toFixed(1)); }
        // 路線起點不在畫面內 → 提示轉頭
        var q0 = pointAt(path, Math.min(4, path.total)), c = proj(q0, 0, q0.n);
        if (!c.front || c.x < 30 || c.x > w - 30) {
          svg.style.display = 'none'; edge.hidden = false;
          edge.className = 'ar-edge ' + (c.side < 0 ? 'left' : 'right');
          edge.textContent = c.side < 0 ? '◀ 路在左邊，請往左轉頭' : '路在右邊，請往右轉頭 ▶';
          edge.style.top = ((zt + zb) / 2) + 'px';
          return;
        }
        svg.style.display = ''; edge.hidden = true;
        // 膠帶：沿路徑每 0.5 公尺和每個轉角點取樣，左右各偏 HALF，遇到相機後方就停
        var ss = [NEAR], q;
        for (q = Math.ceil((NEAR + 0.01) / 0.5) * 0.5; q < tEnd; q += 0.5) ss.push(q);
        path.cum.forEach(function (cv) { if (cv > NEAR && cv < tEnd) ss.push(cv); });
        ss.push(tEnd); ss.sort(function (x, y) { return x - y; });
        var L = [], R = [];
        for (var si = 0; si < ss.length; si++) {
          var p = pointAt(path, ss[si]), l = proj(p, -HALF, p.n), r = proj(p, HALF, p.n);
          if (!l.front || !r.front) break;
          L.push(fmt(l)); R.push(fmt(r));
        }
        ribbon.setAttribute('points', L.concat(R.reverse()).join(' ')); ribbon.style.display = L.length > 1 ? '' : 'none';
        if (mark) { var mp = pano.project(o.mark[0], o.mark[1]); if (mp.front && mp.x > 20 && mp.x < w - 20) { mark.style.display = ''; mark.setAttribute('transform', 'translate(' + mp.x.toFixed(1) + ',' + mp.y.toFixed(1) + ')'); } else mark.style.display = 'none'; }
        // 終點：沒有目的地記號 → 一個窄箭頭頭；有 → 一塊印了字的地貼（字朝著走進來的方向、站在起點看是正的）
        var am = pointAt(path, tEnd), tx0 = -am.n.z, tz0 = am.n.x;
        if (!plate) {
          var AW = 0.3, pa = [[-AW, 0], [AW, 0], [0, AL]], pq = [], aok = true;
          pa.forEach(function (v) { var pr = pano.projectVec(am.x + tx0 * v[1] + am.n.x * v[0], -EYE, am.z + tz0 * v[1] + am.n.z * v[0]); if (!pr.front) aok = false; else pq.push(fmt(pr)); });
          arrow.style.display = aok ? '' : 'none'; if (aok) arrow.setAttribute('points', pq.join(' '));
        } else {
          arrow.style.display = 'none';
          var er = { x: Math.cos(path.psi0), z: -Math.sin(path.psi0) }, fw = { x: Math.sin(path.psi0), z: Math.cos(path.psi0) };
          var cx = am.x + tx0 * PW * 0.5, cz = am.z + tz0 * PW * 0.5;
          function pp(u, v) { return pano.projectVec(cx + er.x * u + fw.x * v, -EYE, cz + er.z * u + fw.z * v); }
          var tl = pp(-PW / 2, PL / 2), tr = pp(PW / 2, PL / 2), bl = pp(-PW / 2, -PL / 2);
          if (tl.front && tr.front && bl.front) {
            plate.style.display = '';
            plate.setAttribute('transform', 'matrix(' + [(tr.x - tl.x) / (PW * 100), (tr.y - tl.y) / (PW * 100), (bl.x - tl.x) / (PL * 100), (bl.y - tl.y) / (PL * 100), tl.x, tl.y].map(function (n) { return n.toFixed(5); }).join(',') + ')');
          } else plate.style.display = 'none';
        }
        // 印在膠帶上的小箭頭（白色，朝行進方向），固定不動
        var CW = 0.085, CL = 0.2, CT = 0.07;
        prints.forEach(function (pg, i) {
          var sc = 1.3 + i * ARR_GAP;
          if (sc > tEnd - 0.35) { pg.style.display = 'none'; return; }
          var m = pointAt(path, sc), tx = -m.n.z, tz = m.n.x;
          var loc = [[-CW, 0], [0, CL], [CW, 0], [CW, -CT], [0, CL - CT], [-CW, -CT]], pts = [], ok = true;
          for (var j = 0; j < 6 && ok; j++) {
            var pr = pano.projectVec(m.x + tx * loc[j][1] + m.n.x * loc[j][0], -EYE, m.z + tz * loc[j][1] + m.n.z * loc[j][0]);
            if (!pr.front) ok = false; else pts.push(fmt(pr));
          }
          if (!ok) { pg.style.display = 'none'; return; }
          pg.style.display = ''; pg.setAttribute('points', pts.join(' '));
        });
      };
      pano.onFrame(update);
      cardObserver = new ResizeObserver(function () {
        st.style.setProperty('--dock', (o.bottom && bottom.offsetHeight ? st.clientHeight - bottom.offsetTop : 0) + 'px');
        update();
      });
      cardObserver.observe(top);
      cardObserver.observe(bottom);
      cardObserver.observe(st);
      if (referenceRoutes.length && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        var lastFrame = 0;
        function animateRoute(now) {
          if (!document.hidden && pano.state.ready && now - lastFrame >= 33) {
            lastFrame = now;
            routePhase = (now % 1500) / 1500 * .65;
            update();
          }
          rafId = requestAnimationFrame(animateRoute);
        }
        rafId = requestAnimationFrame(animateRoute);
      }
      var yaw = o.view != null ? o.view : (o.target == null ? 0 : o.target);
      var pitch = o.pitch == null ? -14 : o.pitch;
      var reset = h('button', 'recenter', '◎ 回正');
      reset.hidden = true;
      reset.onclick = function () {
        pano.resetView(yaw, pitch);
        reset.hidden = true;
        if (o.onYaw) o.onYaw(pano.getYaw());
        pano.el.focus({ preventScroll: true });
      };
      function loadPhoto() {
        reset.hidden = true;
        pano.el.style.visibility = ar.style.visibility = 'hidden';
        note.textContent = '載入照片中…';
        pano.setImage(panoUrl(o.photo), yaw, function (err) {
          if (!st.isConnected) return;
          if (err) {
            note.textContent = '照片載入失敗';
            note.appendChild(btn('重新載入', 'primary', loadPhoto));
            return;
          }
          pano.el.style.visibility = ar.style.visibility = '';
          note.hidden = hintShown;
          hintShown = true;
          note.textContent = '左右滑動看四周';
          setTimeout(function () { note.classList.add('fade'); }, 2400);
          if (o.onYaw) o.onYaw(pano.getYaw());
          update();
          if (o.ready) o.ready();
        }, pitch);
      }
      loadPhoto();
      pano.onMove(function () {
        if (!pano.state.ready) return;
        note.hidden = true;
        reset.hidden = false;
        if (o.onYaw) o.onYaw(pano.getYaw());
      });
      pv.appendChild(note);
      st.appendChild(reset);
    } else if (o.photo) {
      var img = h('img'); img.src = o.landmarks ? panoUrl(o.photo) : thumbUrl(o.photo);
      img.alt = o.caption || ''; if (o.landmarks) img.style.objectFit = 'contain';
      pv.appendChild(img);
    }
    st.appendChild(pv); st.appendChild(ar); st.appendChild(top); if (o.bottom) st.appendChild(bottom);
    if (o.photo && pano && state.screen !== 'arrive') {
      var expand = h('button', 'expand');
      expand.setAttribute('aria-label', '全螢幕看全景');
      expand.setAttribute('aria-pressed', 'false');
      var toolbar = top.querySelector('.top') || top;
      expand.onclick = function () {
        var full = st.classList.toggle('immersive');
        (full ? st : toolbar).appendChild(expand);
        expand.focus({ preventScroll: true });
        expand.setAttribute('aria-pressed', String(full));
        expand.setAttribute('aria-label', full ? '顯示導航操作' : '全螢幕看全景');
        update();
      };
      toolbar.appendChild(expand);
    }
    app.appendChild(st);
  }

  function show(screen, patch) {
    disconnectStage();
    Object.assign(state, patch || {}, { screen: screen });
    if (screen !== 'lobby') { state.previousReference = null; state.resumeGuide = false; }
    document.body.classList.toggle('staged', screen === 'steps' || screen === 'arrive' || screen === 'lobby');
    render();
    window.scrollTo(0, 0);
    var hd = app.querySelector('h1, .say');
    if (hd) { hd.setAttribute('tabindex', '-1'); hd.focus({ preventScroll: true }); }
  }

  function placeLabel(n) { return n.name + (n.floor ? '（' + n.building + ' ' + n.floor + ' 樓）' : ''); }

  function renderStart() {
    app.replaceChildren();
    var brand = h('header', 'brand', '高醫院內導航');
    var logo = h('span', 'logo');
    logo.setAttribute('aria-hidden', 'true');
    brand.prepend(logo);
    app.appendChild(brand);
    app.appendChild(h('h1', null, '您現在在哪裡？'));
    app.appendChild(h('p', 'hint', '點選所在位置，開始 360° 導航。'));
    var g = h('div', 'grid');
    D.starts.forEach(function (id) {
      var n = nodes[id];
      var b = h('button', 'btn card'); b.type = 'button';
      if (n.photo) { var img = h('img'); img.src = thumbUrl(n.photo); img.alt = ''; b.appendChild(img); }
      var t = h('span'); t.appendChild(document.createTextNode(n.name));
      t.appendChild(h('span', 'sub', n.building + ' ' + n.floor + ' 樓'));
      b.appendChild(t);
      b.addEventListener('click', function () {
        if (id === D.lobbyReference.from) {
          show('lobby', { lobbyIndex: -1, reference: 'lobbyReference' });
        } else {
          show('dest', { from: id });
        }
      });
      g.appendChild(b);
    });
    app.appendChild(g);
    var scenes = h('details', 'scenes');
    scenes.appendChild(h('summary', null, '瀏覽其他全景'));
    app.appendChild(scenes);
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      var download = btn('下載離線全景', 'plain full offline', function () {
        download.disabled = true;
        download.textContent = '正在準備離線全景…';
        workerRegistration.then(function (registration) {
          if (!registration) {
            download.textContent = '離線功能暫時無法使用';
            return;
          }
          navigator.serviceWorker.ready.then(function (ready) {
            ready.active.postMessage({ type: 'all' });
          });
        });
      });
      download.setAttribute('aria-live', 'polite');
      app.appendChild(download);
    }
    scenes.appendChild(btn('查看 A 棟電梯／藥局川堂', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'corridorReference' });
    }));
    scenes.appendChild(btn('查看往藥局及 A 棟電梯的長廊', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'hallReference' });
    }));
    scenes.appendChild(btn('查看 A 棟電梯前長廊', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'junctionReference' });
    }));
    scenes.appendChild(btn('查看 A 棟電梯走廊轉角', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'elevatorApproachReference' });
    }));
    scenes.appendChild(btn('查看 9ES 腦中風病房', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'strokeWard9ESReference' });
    }));
    scenes.appendChild(btn('查看胸腔內科候診區', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'clinicWaitingReference' });
    }));
    scenes.appendChild(btn('查看胸腔內科第 1 至 4 診', 'plain full', function () {
      show('lobby', { lobbyIndex: -1, reference: 'clinicRoomsReference' });
    }));
  }

  function landmarkLabel(place) {
    if (place.direction === 'left') return '← ' + place.label;
    if (place.direction === 'right') return '→ ' + place.label;
    return place.label;
  }

  function focusIndex(reference, id) {
    return id ? D[reference].landmarks.findIndex(function (p) { return p.id === id; }) : -1;
  }

  function renderLobby() {
    var reference = state.reference || 'lobbyReference';
    var ref = D[reference];
    var routeIndex = D.firstRoutePanoramas.indexOf(reference);
    var previousScene = state.previousReference ? state.previousReference.reference : ref.previousReference || (routeIndex > 0 && D.firstRoutePanoramas[routeIndex - 1]);
    var nextScene = ref.nextReference || (routeIndex >= 0 && D.firstRoutePanoramas[routeIndex + 1]);
    var index = state.lobbyIndex == null ? -1 : state.lobbyIndex;
    var point = ref.landmarks[index];
    if (point && point.nextReference) nextScene = point.nextReference;
    if (previousScene === nextScene) nextScene = null;
    var top = h('div', 'top scene-title');
    top.appendChild(h('h1', 'say', ref.title));
    top.appendChild(btn(state.resumeGuide ? '回導航' : '返回', 'plain', function () {
      var previous = state.previousReference;
      if (state.resumeGuide) {
        show('steps');
      } else if (previous) {
        show('lobby', previous);
      } else {
        show('start');
      }
    }));
    function openReference(nextReference, focusId) {
      var previous = state.previousReference;
      if (!focusId && previous && previous.reference === nextReference) {
        show('lobby', previous);
      } else {
        show('lobby', {
          reference: nextReference,
          lobbyIndex: focusIndex(nextReference, focusId),
          previousReference: { reference: reference, lobbyIndex: index, previousReference: previous }
        });
      }
    }
    var bottom = h('div', 'scene-controls');
    var nav = h('div', 'nav');
    nav.setAttribute('aria-label', '全景前後切換');
    if (previousScene) {
      nav.appendChild(btn('上一張', nextScene ? 'plain' : 'plain full', function () { openReference(previousScene); }));
    }
    if (nextScene) {
      nav.appendChild(btn((nextScene === ref.nextReference && ref.nextLabel) || '下一張', previousScene ? 'primary' : 'primary full',
        function () { openReference(nextScene, point && point.focusId); }));
    }
    if (nav.children.length) bottom.appendChild(nav);
    if (!ref.landmarks.length) {
      stage({ photo: ref.photo, caption: ref.title, view: ref.view, pitch: ref.pitch, top: top,
        bottom: nav.children.length ? bottom : null });
      return;
    }
    var select = h('select', 'btn full');
    select.setAttribute('aria-label', '選擇地標或方向');
    var all = h('option', null, '查看全部路線與地標');
    all.value = -1;
    select.appendChild(all);
    ref.landmarks.forEach(function (place, i) {
      var option = h('option', null, landmarkLabel(place));
      option.value = i;
      select.appendChild(option);
    });
    select.value = index;
    select.addEventListener('change', function () {
      state.lobbyIndex = Number(select.value);
      renderLobby();
      app.querySelector('select').focus();
    });
    if (ref.landmarks.length > 1) bottom.insertBefore(select, bottom.firstChild);
    if (ref.from) {
      if (nav.firstChild) nav.firstChild.className = 'btn plain';
      nav.appendChild(btn('從大廳開始導航', 'primary full', function () {
        show('dest', { from: ref.from });
      }));
    }
    var defaultLandmark = ref.defaultLandmark && ref.landmarks.find(function (place) {
      return place.id === ref.defaultLandmark;
    });
    var focus = point || defaultLandmark || ref.landmarks[0];
    var landmarks = ref.landmarks.flatMap(function (place) {
      return place.nearbyLandmark ? [place, place.nearbyLandmark] : [place];
    }).concat(ref.contextLandmarks || []);
    var routes = (point ? [point] : landmarks).map(function (place) { return place.floorRoute; }).filter(Boolean);
    if (!point) {
      // A shared straight section is already drawn by the route that branches first.
      routes = routes.map(function (route) {
        if (!route.overviewStart) return route;
        var start = route.overviewStart;
        return Object.assign({}, route, {
          points: [start].concat(route.points.slice(1)),
          startOffset: Math.hypot(start[0] - route.points[0][0], start[1] - route.points[0][1])
        });
      });
    }
    // 同一畫面有分岔時，聚焦的地標也要畫出另一條路線（extraFloorRoutes）
    (focus.extraFloorRoutes || []).forEach(function (route) { routes.push(route); });
    var initialRoute = focus.floorRoute;
    var view = focus.view == null ? (initialRoute ? initialRoute.view : focus.yaw) : focus.view;
    if (initialRoute && focus.nextReference && (!focus.wallArrows || focus.shiftView) && !initialRoute.fixedView) view += (((focus.yaw - view + 540) % 360) - 180) / 2;
    stage({ photo: ref.photo, caption: ref.title, landmarks: landmarks,
      target: null, floorRoutes: routes, view: view,
      pitch: initialRoute ? initialRoute.pitch : (ref.pitch == null ? focus.pitch : ref.pitch), top: top, bottom: bottom,
      onLandmark: function (place) { openReference(place.nextReference, place.focusId); }
    });
  }

  function renderDest() {
    app.replaceChildren();
    var top = h('div', 'top');
    top.appendChild(h('span', 'hint', '您在：' + nodes[state.from].name));
    var back = h('button', 'link', '改位置'); back.type = 'button';
    back.addEventListener('click', function () { show('start'); });
    top.appendChild(back);
    app.appendChild(top);
    app.appendChild(h('h1', null, '您要去哪裡？'));
    var routes = h('div', 'grid routes');
    var g = h('div', 'grid');
    D.destinations.forEach(function (id) {
      var n = nodes[id];
      var r = R.route(D, state.from, id);
      if (id === 'A9_bronch' && r && r.steps.length) {
        routes.appendChild(h('h2', null, n.name + ' · A 棟 9 樓'));
        [r, R.alternative(D, state.from, id, r)].filter(Boolean).forEach(function (route) {
          var steps = routeSteps(route, id);
          var name = via(route);
          routes.appendChild(btn('經 ' + name, 'route-choice', function () {
            show('steps', { to: id, route: route, steps: steps, i: 0 });
          }, (name === 'A 棟電梯' ? '經藥局旁長廊' : '全家對面搭電梯') + ' · 共 ' + steps.length + ' 步'));
        });
        app.appendChild(routes);
        app.appendChild(h('h2', null, '其他地點'));
        return;
      }
      var b = btn(n.name, r ? '' : 'pending', function () {
        if (!r) return show('nopath', { to: id });
        if (r.steps.length === 0) return show('arrive', { to: id, steps: [] });
        show('steps', { to: id, route: r, steps: routeSteps(r, id), i: 0 });
      }, n.building + ' ' + n.floor + ' 樓');
      if (!r) b.appendChild(h('span', 'badge', '建置中'));
      g.appendChild(b);
    });
    app.appendChild(g);
  }

  function renderNoPath() {
    app.replaceChildren();
    app.appendChild(h('h1', null, nodes[state.to].name));
    app.appendChild(h('p', 'notice', '這條路線還在建置中，目前沒有指引。請向服務台或志工詢問。'));
    var nav = h('div', 'nav');
    nav.appendChild(btn('選別的地方', 'primary full', function () { show('dest'); }));
    app.appendChild(nav);
  }

  function routeSteps(route, destination) {
    return route.steps.flatMap(function (step, index) {
      var prev = route.steps[index - 1], next = route.steps[index + 1];
      if (prev && prev.from === 'F1_chest' && step.from === 'F1_lobby' && step.to === 'F1_corr') return [];
      if (prev && prev.from === 'F1_chest' && step.to === 'F1_service') return [];
      if (destination !== 'A9_bronch' && !(step.from === 'F1_chest' && step.to === 'F1_lobby')) return [step];
      var extra = D.firstRouteExtraSteps[step.from + '>' + step.to] || [];
      return [step].concat(extra.map(function (details) {
        var expanded = Object.assign({}, step, details);
        if (details.guide[0] === 'clinicLobbyHallReference' && (!next || next.to !== 'F1_corr')) {
          expanded.guide = ['clinicLobbyHallReference', 'hospitalLobby'];
          expanded.dir = 'right';
          expanded.say = '往柱子右側的醫院大廳走。';
        }
        if (details.guide[0] === 'clinicLobbyHallReference' && destination === 'F1_service') {
          expanded.guide = ['clinicLobbyHallReference', 'toLobby'];
          expanded.dir = 'left';
          expanded.say = '聯合服務中心就在左手邊。';
          expanded.landmarkOnly = true;
        }
        return expanded;
      }));
    });
  }

  function stepGuide(step) {
    var guide = step.guide || D.stepGuides[step.from + '>' + step.to];
    // 尚無專屬路線的步驟也沿用同一張已標記的大廳全景。
    if (!guide && step.from === D.lobbyReference.from) guide = ['lobbyReference', null];
    if (!guide) return null;
    var reference = D[guide[0]];
    var landmark = reference.landmarks.find(function (place) { return place.id === guide[1]; });
    if (step.landmarkOnly) landmark = landmark.nearbyLandmark;
    // 轉身仍能點其他地標，僅反向路段保留地線，避免岔路同時指向兩個目的地。
    var context = (reference.contextLandmarks || []).concat(reference.landmarks.filter(function (place) {
      return place !== landmark;
    }).flatMap(function (place) {
      var reverse = landmark && Math.cos((place.yaw - landmark.yaw) * Math.PI / 180) < 0;
      var pin = reverse || reference.showOtherDirectionsInNavigation ? place :
        Object.assign({}, place, { floorRoute: null });
      return place.nearbyLandmark && place.nearbyLandmark !== landmark ? [pin, place.nearbyLandmark] : [pin];
    }));
    return {
      photo: reference.photo,
      title: reference.title,
      view: reference.view,
      pitch: reference.pitch,
      contextLandmarks: context,
      landmark: landmark
    };
  }

  var preparedRoute;
  function prepareRoute() {
    if (!navigator.serviceWorker || !navigator.serviceWorker.controller || state.route === preparedRoute) return;
    preparedRoute = state.route;
    var photos = state.steps.map(function (step) {
      var guide = stepGuide(step);
      return guide ? guide.photo : step.photo || nodes[step.from].photo;
    });
    photos.push(nodes[state.to].photo);
    navigator.serviceWorker.controller.postMessage({ type: 'route', photos: photos.filter(Boolean) });
  }

  function via(route) {
    return route.steps.some(function (step) {
      return step.from === 'A1_elev' || step.to === 'A1_elev';
    }) ? 'A 棟電梯' : '啟川大樓電梯';
  }

  function renderSteps() {
    var s = state.steps[state.i], total = state.steps.length;
    var top = h('div');
    var row = h('div', 'top');
    var alt = state.route && R.alternative(D, state.from, state.to, state.route);
    var progress = '第 ' + (state.i + 1) + '／' + total + ' 步';
    row.appendChild(h('span', 'progress', progress));
    row.appendChild(h('span', 'destination', nodes[state.to].name));
    var options = h('button', 'link options', '路線選單');
    options.onclick = function () {
      var dialog = h('dialog', 'route-menu');
      dialog.setAttribute('aria-label', '路線選單');
      dialog.appendChild(h('h1', null, '路線選單'));
      dialog.appendChild(h('p', 'hint', s.say));
      if (s.from === 'A9_elev' && s.to === 'A9_outR') {
        dialog.appendChild(h('p', 'hint', '支鏡室對面是呼吸照護中心。'));
      }
      if (alt) {
        dialog.appendChild(h('p', null, '目前經 ' + via(state.route) + '，切換後會從第 1 步開始。'));
        dialog.appendChild(btn('改經 ' + via(alt), 'plain', function () {
          dialog.close();
          show('steps', { route: alt, steps: routeSteps(alt, state.to), i: 0 });
        }));
      }
      dialog.appendChild(btn('重新開始', 'plain', function () {
        if (confirm('要結束目前導航，重新選擇起點嗎？')) {
          dialog.close();
          show('start');
        }
      }));
      dialog.appendChild(btn('繼續導航', 'primary', function () { dialog.close(); }));
      dialog.onclose = function () { dialog.remove(); };
      app.appendChild(dialog);
      dialog.showModal();
    };
    row.appendChild(options);
    top.appendChild(row);
    var bar = h('div', 'bar');
    for (var i = 0; i < total; i++) bar.appendChild(h('i', i <= state.i ? 'passed' : ''));
    top.appendChild(bar);
    var tx = h('div', 'steptext');
    tx.appendChild(dirIcon(s.dir));
    var shortDirections = {
      '從診間出來，往前走到醫院大廳。': '走出診間，直走到醫院大廳',
      '到了醫院大廳。直走到聖誕樹後方，再右轉進川堂。': '走到聖誕樹後方，右轉進川堂',
      '出電梯後右轉，往支鏡室。': '出電梯右轉，往支鏡室',
      '到轉角後右轉，進入 A 棟電梯走廊。': '轉角右轉，進入 A 棟電梯走廊',
      '沿護理站右側往前，走過櫃台後左轉，繼續往支鏡室。': '靠護理站右側走，過櫃台後左轉'
    };
    var instruction = h('p', 'say');
    var phrases = (shortDirections[s.say] || s.say).split('，');
    phrases.forEach(function (phrase, index) {
      instruction.appendChild(h('span', 'phrase', phrase + (index < phrases.length - 1 ? '，' : '')));
    });
    instruction.setAttribute('aria-label', progress + '，' + instruction.textContent);
    tx.appendChild(instruction);
    top.appendChild(tx);

    var bottom = h('div');
    var curYaw = null, calText = null;
    if (CAL) {
      var key = s.from + '>' + s.to, panel = h('div', 'calpanel');
      panel.appendChild(h('div', null, '校正 ' + key));
      calText = h('div', null, '目前視角：—'); panel.appendChild(calText);
      var out = h('textarea'); out.rows = 4; out.readOnly = true; out.value = JSON.stringify(calLoad());
      var save = btn('存下這個視角（箭頭指的方向）', 'plain', function () {
        var c = calLoad(); c[key] = curYaw == null ? 0 : curYaw; calSave(c); out.value = JSON.stringify(c);
        // 同時送給本機伺服器存成檔案（使用者不必複製貼上）；伺服器沒支援就忽略
        fetch('/__calib', { method: 'POST', body: JSON.stringify(c) }).then(function (r) { save.firstChild.firstChild.textContent = r.ok ? '已存下並自動存檔 ✓（可繼續下一步）' : '已存下（自動存檔失敗）'; }).catch(function () {});
      });
      panel.appendChild(save); panel.appendChild(out);
      bottom.appendChild(panel);
    }
    var nav = h('div', 'nav');
    if (state.i > 0) nav.appendChild(btn('上一步', 'plain', function () { show('steps', { i: state.i - 1 }); }));
    var last = state.i === total - 1;
    function advance() {
      if (performance.now() - lastAdvance < 320) return;
      lastAdvance = performance.now();
      last ? show('arrive') : show('steps', { i: state.i + 1 });
    }
    nav.appendChild(btn(last ? '我到了' : '下一步', 'primary' + (state.i > 0 ? '' : ' full'), advance));
    bottom.appendChild(nav);
    bottom.appendChild(h('div', 'mini', '原型，非院方官方版本，請以現場指示為準'));

    var nx = state.steps[state.i + 1];
    var nextGuide = nx && stepGuide(nx);
    var nextPhoto = nextGuide ? nextGuide.photo : nx ? nx.photo || nodes[nx.from].photo : nodes[state.to].photo;
    var guide = stepGuide(s);
    var landmark = guide && guide.landmark;
    var floorRoute = landmark && landmark.floorRoute;
    var contextRoutes = guide ? guide.contextLandmarks.map(function (place) {
      var route = place.floorRoute;
      if (route && route.overviewStart) {
        var start = route.overviewStart;
        return Object.assign({}, route, {
          points: [start].concat(route.points.slice(1)),
          startOffset: Math.hypot(start[0] - route.points[0][0], start[1] - route.points[0][1])
        });
      }
      return route;
    }).filter(Boolean) : [];
    var target = guide || s.mode === 'elevator' ? null : stepYaw(s);
    if (target != null && !s.path && !s.mark) {
      var radians = target * Math.PI / 180;
      floorRoute = {
        view: s.view == null ? target : s.view, pitch: -14, widthScale: .76,
        points: [0.9, 7].map(function (distance) {
          return [Math.sin(radians) * distance, Math.cos(radians) * distance];
        })
      };
      target = null;
    }
    var view = floorRoute ? floorRoute.view : landmark ? landmark.yaw : guide ? guide.view : s.view;
    if (floorRoute && landmark && landmark.nextReference && (!landmark.wallArrows || landmark.shiftView) && !floorRoute.fixedView) {
      view += (((landmark.yaw - view + 540) % 360) - 180) / 2;
    }
    stage({
      photo: guide ? guide.photo : s.photo || nodes[s.from].photo,
      ready: function () {
        if (nextPhoto) { var pre = new Image(); pre.src = panoUrl(nextPhoto); }
        prepareRoute();
      },
      caption: '您現在的位置：' + (guide ? guide.title : nodes[s.from].name),
      landmarks: guide ? (landmark ? [landmark, landmark.nearbyLandmark].filter(Boolean) : []).concat(guide.contextLandmarks) : null,
      floorRoutes: floorRoute ? [floorRoute].concat(contextRoutes) : contextRoutes,
      target: target,
      path: s.mode === 'elevator' ? null : s.path, view: view,
      pitch: floorRoute ? floorRoute.pitch : landmark ? landmark.pitch : guide ? guide.pitch : null,
      mark: guide ? null : s.mark, top: top, bottom: bottom,
      onLandmark: function (place) {
        var ref = place.nextReference;
        if (place === landmark && D[ref].photo === nextPhoto) return advance();
        // 分支只開啟全景，不改動原本的路線與步數。
        show('lobby', { reference: ref, lobbyIndex: focusIndex(ref, place.focusId),
          previousReference: null, resumeGuide: true });
      },
      onYaw: function (y) { curYaw = y; if (calText) calText.textContent = '目前視角：' + y + '°（0 = 相機正面，正數向右）'; }
    });

  }

  function renderArrive() {
    var top = h('div', 'done');
    top.appendChild(h('div', 'arrival-check', '✓'));
    top.appendChild(h('h1', null, '您到了'));
    top.appendChild(h('p', 'say', placeLabel(nodes[state.to])));
    var bottom = h('div');
    var nav = h('div', 'nav');
    if (state.steps && state.steps.length) {
      nav.appendChild(btn('上一步', 'plain full', function () { show('steps', { i: state.steps.length - 1 }); }));
    }
    nav.appendChild(btn('再去別的地方', 'primary full', function () { show('dest', { from: state.to }); }));
    nav.appendChild(btn('回到最前面', 'plain full', function () { show('start'); }));
    bottom.appendChild(nav);
    bottom.appendChild(h('div', 'mini', D.disclaimer));
    var ag = D.arrivalGuides && D.arrivalGuides[state.to];
    var aref = ag && D[ag[0]], aplace = aref && aref.landmarks.find(function (p) { return p.id === ag[1]; });
    if (aplace) {
      stage({ photo: aref.photo, caption: '目的地：' + nodes[state.to].name, landmarks: [Object.assign({}, aplace, { floorRoute: null })],
        floorRoutes: [], target: null, view: aplace.yaw, pitch: -6, top: top, bottom: bottom });
    } else {
      stage({ photo: nodes[state.to].photo, caption: '目的地：' + nodes[state.to].name, target: null, top: top, bottom: bottom });
    }
  }

  function render() {
    ({ start: renderStart, lobby: renderLobby, dest: renderDest, nopath: renderNoPath, steps: renderSteps, arrive: renderArrive })[state.screen]();
  }
  // 檢查用：?scene=<場景代號>&i=<地標序號，-1 為全部> 直接開啟自由瀏覽的某個場景（例如 ?scene=hallReference&i=0）
  var SC = /[?&]scene=(\w+)(?:&i=(-?\d+))?/.exec(location.search);
  if (SC && D[SC[1]] && D[SC[1]].landmarks) show('lobby', { reference: SC[1], lobbyIndex: SC[2] == null ? -1 : +SC[2] });
  else if (/[?&]arrive=(\w+)/.test(location.search) && nodes[RegExp.$1]) show('arrive', { to: RegExp.$1, steps: [] });
  else render();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var button = app.querySelector('.offline');
      if (!button || !e.data || e.data.type !== 'offline') return;
      var status = e.data;
      button.disabled = !status.finished;
      button.textContent = '已下載 ' + status.done + '／' + status.total;
      if (status.finished) button.textContent += status.done === status.total ? '，可離線使用' : '，點此重試';
    });
    var workerRegistration = navigator.serviceWorker.register('sw.js').catch(function () {
      var button = app.querySelector('.offline');
      if (button) { button.textContent = '離線功能暫時無法使用'; button.disabled = true; }
    });
  }
})();
