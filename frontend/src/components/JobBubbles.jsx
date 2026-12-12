import { useEffect, useMemo, useRef } from 'react';

// 岗位库存：每次打开页面随机抽 6 个，避免固定岗位名和颜色长期占位
const JOB_POOL = [
  '产品经理', '采购工程师', '嵌入式开发', '市场营销', '数据分析师', '硬件工程师',
  '前端开发', '后端开发', '算法工程师', '测试工程师', 'UI 设计', '用户研究',
  '内容运营', '短视频运营', '项目管理', '供应链', '财务分析', '人力资源',
  '法务专员', '量化研究', '咨询顾问', '游戏策划', '生物制药', '芯片设计',
];
const PALETTES = [
  ['#6366f1', '#38bdf8'], ['#0ea5e9', '#34d399'], ['#8b5cf6', '#f472b6'],
  ['#f59e0b', '#fb7185'], ['#14b8a6', '#3b82f6'], ['#a78bfa', '#60a5fa'],
  ['#f97316', '#facc15'], ['#ec4899', '#8b5cf6'], ['#10b981', '#84cc16'],
  ['#06b6d4', '#6366f1'], ['#e11d48', '#f59e0b'], ['#7c3aed', '#0ea5e9'],
];
const SIZES = [132, 116, 106, 96, 88, 78];

function shuffle(arr) {
  return [...arr].sort(() => Math.random() - 0.5);
}

function pickJobs() {
  const titles = shuffle(JOB_POOL).slice(0, 6);
  const palettes = shuffle(PALETTES).slice(0, 6);
  return titles.map((title, i) => ({ title, size: SIZES[i], from: palettes[i][0], to: palettes[i][1] }));
}

/**
 * 岗位气泡：各自不同大小、渐变色，漂浮 + 形变 + 相互碰撞。
 * 位置/碰撞用 rAF 物理模拟直接改 DOM，形变用 CSS border-radius 动画。
 */
export default function JobBubbles() {
  const stageRef = useRef(null);
  const nodeRefs = useRef([]);
  const jobs = useMemo(() => pickJobs(), []); // 每次挂载随机抽 6 个岗位

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;

    let W = stage.clientWidth;
    let H = stage.clientHeight;
    const rand = (min, max) => min + Math.random() * (max - min);

    const bodies = jobs.map((j) => {
      const r = j.size / 2;
      const angle = rand(0, Math.PI * 2);
      const speed = rand(24, 42);
      return {
        r,
        x: rand(r, Math.max(r + 1, W - r)),
        y: rand(r, Math.max(r + 1, H - r)),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        wobble: rand(0.6, 1.2),
        phase: rand(0, Math.PI * 2),
      };
    });

    // 初始防重叠
    for (let k = 0; k < 40; k += 1) {
      for (let i = 0; i < bodies.length; i += 1) {
        for (let m = i + 1; m < bodies.length; m += 1) {
          const a = bodies[i];
          const b = bodies[m];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const min = a.r + b.r + 6;
          if (dist < min) {
            const push = (min - dist) / 2;
            const nx = dx / dist;
            const ny = dy / dist;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
          }
        }
      }
      for (const b of bodies) {
        b.x = Math.min(Math.max(b.x, b.r), W - b.r);
        b.y = Math.min(Math.max(b.y, b.r), H - b.r);
      }
    }

    let raf;
    let last = performance.now();

    const step = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      W = stage.clientWidth;
      H = stage.clientHeight;

      for (const b of bodies) {
        // 轻微游走，避免匀速直线太呆板
        b.vx += Math.cos(t / 900 + b.phase) * 14 * b.wobble * dt;
        b.vy += Math.sin(t / 1100 + b.phase) * 14 * b.wobble * dt;
        // 限速
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const max = 62;
        const min = 18;
        if (sp > max) {
          b.vx = (b.vx / sp) * max;
          b.vy = (b.vy / sp) * max;
        } else if (sp < min) {
          b.vx = (b.vx / sp) * min;
          b.vy = (b.vy / sp) * min;
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;

        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
        if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy); }
      }

      // 两两弹性碰撞（等质量近似：沿法线交换速度分量）
      for (let i = 0; i < bodies.length; i += 1) {
        for (let m = i + 1; m < bodies.length; m += 1) {
          const a = bodies[i];
          const b = bodies[m];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const min = a.r + b.r;
          if (dist < min) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (min - dist) / 2;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            const avn = a.vx * nx + a.vy * ny;
            const bvn = b.vx * nx + b.vy * ny;
            const swap = bvn - avn;
            a.vx += nx * swap;
            a.vy += ny * swap;
            b.vx -= nx * swap;
            b.vy -= ny * swap;
          }
        }
      }

      bodies.forEach((b, i) => {
        const node = nodeRefs.current[i];
        if (node) node.style.transform = `translate(${b.x - b.r}px, ${b.y - b.r}px)`;
      });

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="bubbles-stage" ref={stageRef} aria-hidden="true">
      {jobs.map((j, i) => (
        <div
          key={j.title}
          ref={(el) => { nodeRefs.current[i] = el; }}
          className="job-bubble"
          style={{
            width: j.size,
            height: j.size,
            background: `linear-gradient(135deg, ${j.from}, ${j.to})`,
            animationDelay: `${-i * 1.7}s`,
            fontSize: Math.max(13, j.size * 0.14),
          }}
        >
          <span>{j.title}</span>
        </div>
      ))}
    </div>
  );
}
