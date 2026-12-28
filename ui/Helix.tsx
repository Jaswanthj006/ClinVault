import React, { useEffect, useRef } from "react";
export function Helix({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    let t = 0,
      last = 0,
      handle = 0;
    function paint() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        mobile = w <= 620,
        d = Math.min(devicePixelRatio, 2);
      if (
        canvas.width !== Math.round(w * d) ||
        canvas.height !== Math.round(h * d)
      ) {
        canvas.width = w * d;
        canvas.height = h * d;
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w * (mobile ? 0.52 : 0.76), mobile ? h - 55 : h * 0.51);
      ctx.rotate(mobile ? -0.23 : -0.49);
      const scale = mobile
        ? Math.min(0.57, w / 680)
        : Math.min(w / 1060, h / 322);
      ctx.scale(scale, scale);
      ctx.globalCompositeOperation = "lighter";
      const angle = (x) => x / 89 + 0.4 + t + (paused ? 0 : scrollY * 0.002);
      const colors = ["181,137,255", "255,154,114"];
      function point(x, j, o = 0) {
        const a = angle(x) + j * Math.PI,
          z = Math.cos(a),
          radius = 111 + o;
        return [x + z * 29, Math.sin(a) * radius, z];
      }
      for (let i = 0; i < 530; i++) {
        const x = Math.sin(i * 357) * 420,
          y = Math.cos(i * 971) * 310;
        ctx.fillStyle = "rgba(238,190,255," + (0.12 + 0.18 * Math.sin(i)) + ")";
        ctx.beginPath();
        ctx.arc(x, y, 0.5 + (i % 4) * 0.24, 0, 7);
        ctx.fill();
      }
      for (let x = -450; x < 520; x += 13) {
        const a = point(x, 0),
          b = point(x, 1);
        for (let i = 0; i <= 32; i++) {
          const k = i / 32;
          ctx.fillStyle =
            "rgba(" +
            colors[+(k > 0.5)] +
            "," +
            (0.22 + 0.22 * Math.abs(k - 0.5)) +
            ")";
          ctx.beginPath();
          ctx.arc(
            a[0] * (1 - k) + b[0] * k,
            a[1] * (1 - k) + b[1] * k,
            1.28,
            0,
            7,
          );
          ctx.fill();
        }
      }
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 44; i++) {
          ctx.beginPath();
          for (let x = -470; x <= 520; x += 4) {
            const o = Math.sin(i * 2.4 + x / 95) * 19;
            const [u, v] = point(x, j, o);
            ctx.lineTo(
              u + Math.cos(i * 2.4 + x / 95) * 19,
              v + Math.cos(i * 2.4 + x / 95) * 10,
            );
          }
          ctx.strokeStyle = "rgba(" + colors[j] + ",.17)";
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
        for (let x = -460; x < 510; x += 3) {
          for (let i = 0; i < 10; i++) {
            const a = i * 2.4 + x * 0.08;
            const [u, v, z] = point(x, j, Math.cos(a) * 20);
            ctx.fillStyle = "rgba(" + colors[j] + "," + (0.36 + 0.18 * z) + ")";
            ctx.beginPath();
            ctx.arc(
              u + Math.sin(a) * 19,
              v + Math.sin(a) * 10,
              1.1 + 0.55 * z + 0.4 * Math.sin(i * x),
              0,
              7,
            );
            ctx.fill();
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }

    function frame(now: number) {
      if (now - last > 48 && canvas.getBoundingClientRect().bottom > 0) {
        t += 0.009;
        paint();
        last = now;
      }
      handle = requestAnimationFrame(frame);
    }
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    if (!paused) handle = requestAnimationFrame(frame);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(handle);
    };
  }, [paused]);
  return <canvas ref={ref} aria-hidden="true" />;
}
