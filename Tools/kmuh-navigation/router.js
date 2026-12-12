// 路線演算法：地點＋相鄰關係 → 最短路線，每個邊一個步驟。
(function (root) {
  function flip(dir) {
    if (dir === 'up') return 'down';
    if (dir === 'down') return 'up';
    return null;
  }

  function buildGraph(data, opts) {
    var avoidStairs = !opts || opts.avoidStairs !== false;
    var adj = {};
    function add(from, link) { (adj[from] = adj[from] || []).push(link); }
    data.edges.forEach(function (e) {
      if (avoidStairs && e.mode === 'stairs') return;
      var cost = e.cost == null ? 10 : e.cost;
      add(e.from, { to: e.to, say: e.say, dir: e.dir == null ? null : e.dir, mode: e.mode, cost: cost, photo: e.photo || null, yaw: e.yaw == null ? null : e.yaw, path: e.path || null, view: e.view == null ? null : e.view, mark: e.mark || null });
      if (e.sayBack) {
        add(e.to, { to: e.from, say: e.sayBack, dir: e.dirBack != null ? e.dirBack : flip(e.dir), mode: e.mode, cost: cost, photo: e.photoBack || null, yaw: e.yawBack == null ? null : e.yawBack });
      }
    });
    return adj;
  }

  // opts.avoid：不可途經的節點 id 陣列（終點不受限）
  // 回傳 { cost, steps:[{from,to,say,dir,mode,photo}] }；到不了回傳 null；起訖相同回傳空步驟
  function route(data, fromId, toId, opts) {
    var adj = buildGraph(data, opts);
    var avoid = {};
    ((opts && opts.avoid) || []).forEach(function (id) { avoid[id] = true; });
    if (fromId === toId) return { cost: 0, steps: [] };
    var dist = {}, prev = {}, done = {};
    dist[fromId] = 0;
    for (;;) {
      var cur = null;
      Object.keys(dist).forEach(function (id) {
        if (!done[id] && (cur === null || dist[id] < dist[cur])) cur = id;
      });
      if (cur === null) return null;
      if (cur === toId) break;
      done[cur] = true;
      (adj[cur] || []).forEach(function (l) {
        if (avoid[l.to] && l.to !== toId) return;
        var nd = dist[cur] + l.cost;
        if (dist[l.to] === undefined || nd < dist[l.to]) { dist[l.to] = nd; prev[l.to] = { from: cur, link: l }; }
      });
    }
    var steps = [], id = toId;
    while (id !== fromId) {
      var p = prev[id];
      steps.unshift({ from: p.from, to: id, say: p.link.say, dir: p.link.dir, mode: p.link.mode, photo: p.link.photo, yaw: p.link.yaw, path: p.link.path, view: p.link.view, mark: p.link.mark });
      id = p.from;
    }
    return { cost: dist[toId], steps: steps };
  }

  // 另一條路線：避開目前路線上搭電梯／樓梯／手扶梯的起點；沒有就回傳 null
  function alternative(data, fromId, toId, current, opts) {
    if (!current || !current.steps.length) return null;
    var avoid = current.steps.filter(function (s) { return s.mode !== 'walk'; }).map(function (s) { return s.from; });
    if (!avoid.length) return null;
    var o = Object.assign({}, opts || {}, { avoid: avoid });
    var alt = route(data, fromId, toId, o);
    if (!alt) return null;
    var sig = function (r) { return r.steps.map(function (s) { return s.to; }).join('>'); };
    return sig(alt) === sig(current) ? null : alt;
  }

  var R = { route: route, alternative: alternative, buildGraph: buildGraph };
  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else root.KMUH_ROUTER = R;
})(this);
