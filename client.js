window.__ModuleLoader__.load({
  id: 'local-usage-orb-web',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const SIZE = 54
    const MARGIN = 12
    const R = 25.2
    const CIRC = 2 * Math.PI * R
    const STORE = 'usageOrb.v1'
    const CLS = 'dsh-usage-orb'
    const CSS = `
      .${CLS}[data-dragging="true"] { transition: none !important; }
      .${CLS}[data-dragging="true"] svg { filter: none !important; }
      .${CLS}[data-dragging="true"] { will-change: transform; }
    `
    const tone = (p) => (p >= 95 ? '#d9534f' : p >= 80 ? '#e0a020' : '#2aa198')
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi))

    function readStore() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORE) || '{}')
        return raw && typeof raw === 'object' ? raw : {}
      } catch {
        return {}
      }
    }
    function writeStore(patch) {
      try {
        localStorage.setItem(STORE, JSON.stringify({ ...readStore(), ...patch }))
      } catch {
        /* 隐私模式下存不进去也不影响使用 */
      }
    }

    function useSnapshot() {
      const [data, setData] = React.useState(null)
      const load = React.useCallback(() => {
        fetch('/usage-orb/snapshot', { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => {
            if (json) setData(json)
          })
          .catch(() => {})
      }, [])
      React.useEffect(() => {
        load()
        const timer = setInterval(load, 60_000)
        return () => clearInterval(timer)
      }, [load])
      return { data, load }
    }

    // 键盘弹出只压缩视觉视口底部：量出被占掉的高度，把球留在看得见的地方。
    function useViewport() {
      const [vp, setVp] = React.useState(() => {
        const w = window.innerWidth || 360
        const h = window.innerHeight || 800
        const vv = window.visualViewport
        return { w, h, visH: vv ? Math.min(h, vv.height + vv.offsetTop) : h }
      })
      React.useEffect(() => {
        const vv = window.visualViewport
        const read = () => {
          const w = window.innerWidth || 360
          const h = window.innerHeight || 800
          // 键盘可能只缩视觉视口，也可能连布局视口一起缩，两种都取较小值。
          const visible = vv ? Math.min(h, vv.height + vv.offsetTop) : h
          const next = { w, h, visH: visible }
          setVp((prev) =>
            prev.w === next.w && prev.h === next.h && Math.abs(prev.visH - next.visH) < 1 ? prev : next,
          )
        }
        read()
        window.addEventListener('resize', read)
        window.addEventListener('orientationchange', read)
        if (vv) {
          vv.addEventListener('resize', read)
          vv.addEventListener('scroll', read)
        }
        return () => {
          window.removeEventListener('resize', read)
          window.removeEventListener('orientationchange', read)
          if (vv) {
            vv.removeEventListener('resize', read)
            vv.removeEventListener('scroll', read)
          }
        }
      }, [])
      return vp
    }

    function Row(props) {
      return h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', gap: 16, marginTop: 6 } },
        h('span', { style: { opacity: 0.72 } }, props.label),
        h('span', { style: { fontWeight: 600, color: props.color } }, props.value),
      )
    }

    function Orb() {
      const { data, load } = useSnapshot()
      const vp = useViewport()
      const saved = React.useMemo(readStore, [])
      const [open, setOpen] = React.useState(false)
      const [metric, setMetric] = React.useState(saved.metric === 'vibe' ? 'vibe' : 'api')
      const [edge, setEdge] = React.useState(saved.edge === 'left' ? 'left' : 'right')
      const [y, setY] = React.useState(() => {
        const keep = Number(saved.y)
        return Number.isFinite(keep) && keep > 0 ? keep : Math.max(80, (window.innerHeight || 800) - 220)
      })
      const wrapRef = React.useRef(null)
      const drag = React.useRef(null)
      const lastTap = React.useRef(0)
      const baseHeight = React.useRef(window.innerHeight || 800)

      React.useEffect(() => {
        const onOrientation = () => {
          baseHeight.current = window.innerHeight || 800
        }
        window.addEventListener('orientationchange', onOrientation)
        return () => window.removeEventListener('orientationchange', onOrientation)
      }, [])

      // 拖动期间数据刷新会让 React 把 left/top 写回旧 state，这里同帧纠正。
      React.useLayoutEffect(() => {
        const el = wrapRef.current
        const d = drag.current
        if (!el || !d || !el.dataset || el.dataset.dragging !== 'true') return
        el.style.left = `${d.baseX}px`
        el.style.top = `${d.baseY}px`
      })

      // 位置基准取“历史最大窗口高度”：键盘只会压缩视口，不该把球顶走。
      const baseHRef = baseHeight
      if (vp.h > baseHRef.current) baseHRef.current = vp.h
      const baseH = baseHRef.current
      // 系统键盘是独立窗口，画在应用窗口之上，WebView 里的内容盖不住它。
      // 能做的是让球停到可见区之内（键盘上沿），键盘收起再回到原位。
      const limitH = Math.min(baseH, Math.max(220, vp.visH))
      const displayY = clamp(y, 8, limitH - SIZE - 8)
      const x = edge === 'left' ? MARGIN : Math.max(MARGIN, vp.w - SIZE - MARGIN)

      const api = data && data.budget && data.budget.api ? data.budget.api : null
      const vibe = data && data.budget && data.budget.vibe ? data.budget.vibe : null
      const shown = metric === 'vibe' ? vibe : api
      const pct = shown ? Math.round(shown.pct) : null
      // 额度拿不到时退化成今日 token，不显示「…」。
      const fallback = data && data.tokens ? data.tokens.todayText : null
      const label = pct !== null ? `${pct}%` : fallback !== null ? fallback : '…'
      const ring = shown ? tone(shown.pct) : '#8c919b'
      const cardAbove = displayY > 260

      const pick = (next) => {
        setMetric(next)
        writeStore({ metric: next })
      }

      const onDown = (event) => {
        const el = wrapRef.current
        if (!el) return
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          /* 没有指针捕获也能拖 */
        }
        // 用 dataset 关过渡和阴影：React 重渲染不会把它清掉。
        el.dataset.dragging = 'true'
        drag.current = {
          id: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          baseX: x,
          baseY: displayY,
          moved: false,
          raf: 0,
        }
      }

      const onMove = (event) => {
        const d = drag.current
        if (!d || event.pointerId !== d.id) return
        const cx = Number.isFinite(event.clientX) ? event.clientX : d.lastX ?? d.startX
        const cy = Number.isFinite(event.clientY) ? event.clientY : d.lastY ?? d.startY
        const dx = cx - d.startX
        const dy = cy - d.startY
        if (!d.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) d.moved = true
        if (!d.moved) return
        d.dx = dx
        d.dy = dy
        d.lastX = event.clientX
        d.lastY = event.clientY
        if (d.raf) return
        d.raf = requestAnimationFrame(() => {
          d.raf = 0
          const el = wrapRef.current
          if (el) el.style.transform = `translate3d(${d.dx}px, ${d.dy}px, 0)`
        })
      }

      const onUp = (event) => {
        const d = drag.current
        if (!d || event.pointerId !== d.id) return
        drag.current = null
        const el = wrapRef.current
        if (d.raf) cancelAnimationFrame(d.raf)
        // 快速甩动时最后一次 move 可能落在抬手之前，用抬手坐标重算。
        const cx = Number.isFinite(event.clientX) ? event.clientX : d.lastX ?? d.startX
        const cy = Number.isFinite(event.clientY) ? event.clientY : d.lastY ?? d.startY
        const dx = cx - d.startX
        const dy = cy - d.startY
        const tap = !d.moved && Math.abs(dx) < 6 && Math.abs(dy) < 6
        if (tap) {
          if (el) {
            el.style.transform = ''
            if (el.dataset) el.dataset.dragging = 'false'
          }
          const now = Date.now()
          // 卡片区域的触摸这层 WebView 收不到，所以切换指标放在球上：双击切换。
          if (now - lastTap.current < 320) {
            lastTap.current = 0
            pick(metric === 'api' ? 'vibe' : 'api')
            if (!open) load()
            setOpen(true)
            return
          }
          lastTap.current = now
          if (!open) load()
          setOpen((v) => !v)
          return
        }
        const finalY = Math.round(clamp(d.baseY + dy, 8, limitH - SIZE - 8))
        const centerX = d.baseX + SIZE / 2 + dx
        const nextEdge = centerX < vp.w / 2 ? 'left' : 'right'
        const targetX = nextEdge === 'left' ? MARGIN : Math.max(MARGIN, vp.w - SIZE - MARGIN)
        if (el) {
          // 先把 left/top 落到目标位置，再清掉位移：否则清 transform 的那一帧会闪回原点。
          el.style.transition = 'none'
          el.style.left = `${targetX}px`
          el.style.top = `${finalY}px`
          el.style.transform = ''
          if (el.dataset) el.dataset.dragging = 'false'
          requestAnimationFrame(() => {
            if (el) el.style.transition = ''
          })
        }
        setY(finalY)
        setEdge(nextEdge)
        writeStore({ y: finalY, edge: nextEdge })
      }

      const card = h(
        'div',
        {
          style: {
            position: 'absolute',
            left: edge === 'left' ? 0 : 'auto',
            right: edge === 'left' ? 'auto' : 0,
            top: cardAbove ? 'auto' : SIZE + 10,
            bottom: cardAbove ? SIZE + 10 : 'auto',
            width: 214,
            padding: '12px 14px',
            borderRadius: 14,
            background: 'var(--dsw-alias-surface-raised, #fff)',
            boxShadow: '0 8px 28px rgba(0,0,0,.18)',
            border: '1px solid var(--dsw-alias-border-subtle, rgba(0,0,0,.08))',
            color: 'var(--dsw-alias-text-primary, #1b1f24)',
            textAlign: 'left',
            pointerEvents: 'auto',
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: 6,
            },
          },
          h('span', { style: { fontWeight: 600, fontSize: 13 } }, 'Mistral 额度'),
          h('span', { style: { fontSize: 11, opacity: 0.55 } }, metric === 'api' ? 'API' : 'Vibe'),
        ),
        api || vibe
          ? null
          : h(
              'div',
              { style: { fontSize: 12, opacity: 0.7, lineHeight: 1.4 } },
              '额度不可用：检查凭据 ',
              h('code', { style: { fontSize: 11 } }, 'MISTRAL_API_KEY'),
              '，下面只显示本机 token 用量。',
            ),
        h(Row, { label: 'API', value: api ? `${api.pct}%` : '—', color: api ? tone(api.pct) : undefined }),
        h(Row, { label: 'Vibe', value: vibe ? `${vibe.pct}%` : '—', color: vibe ? tone(vibe.pct) : undefined }),
        shown && shown.budget
          ? h(
              'div',
              { style: { fontSize: 11, opacity: 0.55, marginTop: 4 } },
              `上限 ${shown.currency === 'USD' ? '$' : ''}${shown.budget}`,
            )
          : null,
        h('div', { style: { height: 1, background: 'rgba(0,0,0,.08)', margin: '10px -2px' } }),
        h(Row, { label: '今日 tok', value: data && data.tokens ? data.tokens.todayText : '—' }),
        h(Row, { label: '本月 tok', value: data && data.tokens ? data.tokens.monthText : '—' }),
        shown && shown.resetAt
          ? h('div', { style: { fontSize: 11, opacity: 0.55, marginTop: 8 } }, `重置 ${shown.resetAt.slice(0, 10)}`)
          : null,
        h('div', { style: { fontSize: 11, opacity: 0.5, marginTop: 8 } }, '双击球切换显示项'),
      )

      return h(
        React.Fragment,
        null,
        h('style', { key: 'css' }, CSS),
        open
          ? h('div', {
              key: 'backdrop',
              onPointerDown: () => setOpen(false),
              style: { position: 'fixed', inset: 0, zIndex: 2147482999, pointerEvents: 'auto' },
            })
          : null,
        h(
          'div',
          {
            key: 'orb',
            className: CLS,
            ref: wrapRef,
            style: {
              position: 'fixed',
              left: x,
              top: displayY,
              width: SIZE,
              height: SIZE,
              zIndex: 2147483000,
              pointerEvents: 'auto',
              overflow: 'visible',
              touchAction: 'none',
              transition: 'left .22s ease, top .22s ease',
              userSelect: 'none',
              WebkitUserSelect: 'none',
            },
          },
          open ? card : null,
          h(
            'button',
            {
              type: 'button',
              'aria-label': 'Mistral 额度',
              onPointerDown: onDown,
              onPointerMove: onMove,
              onPointerUp: onUp,
              onPointerCancel: onUp,
              style: {
                width: SIZE,
                height: SIZE,
                minWidth: SIZE,
                minHeight: SIZE,
                maxWidth: SIZE,
                maxHeight: SIZE,
                display: 'grid',
                placeItems: 'center',
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                boxShadow: 'none',
                boxSizing: 'border-box',
                appearance: 'none',
                WebkitAppearance: 'none',
                padding: 0,
                margin: 0,
                cursor: 'grab',
                touchAction: 'none',
                lineHeight: 0,
                opacity: 1,
                transition: 'none',
              },
            },
            h(
              'svg',
              {
                width: SIZE,
                height: SIZE,
                viewBox: '0 0 54 54',
                style: {
                  display: 'block',
                  overflow: 'visible',
                  // drop-shadow 跟随圆形轮廓；box-shadow 会画出方形盒子的影子。
                  filter: 'drop-shadow(0 3px 10px rgba(0,0,0,.18))',
                },
              },
              h('circle', {
                cx: 27,
                cy: 27,
                r: R,
                style: { fill: 'var(--dsw-alias-surface-raised, #fff)' },
                stroke: 'rgba(0,0,0,.10)',
                strokeWidth: 2.5,
              }),
              pct !== null
                ? h('circle', {
                    cx: 27,
                    cy: 27,
                    r: R,
                    fill: 'none',
                    stroke: ring,
                    strokeWidth: 3,
                    strokeLinecap: 'round',
                    strokeDasharray: `${Math.max(0.02, Math.min(1, (shown ? shown.pct : 0) / 100)) * CIRC} ${CIRC}`,
                    transform: 'rotate(-90 27 27)',
                    style: { transition: 'stroke-dasharray .3s ease, stroke .3s ease' },
                  })
                : null,
              h(
                'text',
                {
                  x: 27,
                  y: 27,
                  textAnchor: 'middle',
                  dominantBaseline: 'central',
                  fontSize: 13,
                  fontWeight: 600,
                  fill: ring,
                  style: { fontFamily: 'system-ui, -apple-system, sans-serif' },
                },
                label,
              ),
            ),
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'usage-orb', order: 50 }, Orb),
        )
      },
    }
  },
})
