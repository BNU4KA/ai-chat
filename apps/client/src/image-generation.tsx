'use dom';

import type { DOMProps } from 'expo/dom';
import { useEffect, useRef } from 'react';

interface Props {
  dom?: DOMProps;
  photoUrl?: string;
  paused: boolean;
  ready: boolean;
  onRevealed: () => Promise<void>;
}

const size = 560;
const loopMs = 120_000;

// Share the clock across remounts. Discard long frame gaps instead of
// fast-forwarding the curtain when a tab wakes or the main thread stalls.
let lastFrame = 0;
let elapsed = 0;
function fogPhase(now: number) {
  if (lastFrame && now > lastFrame) elapsed = (elapsed + Math.min(now - lastFrame, 50)) % loopMs;
  lastFrame = Math.max(lastFrame, now);
  return (elapsed / loopMs) * 2 * Math.PI;
}

// Only sample the dot colors. The full-resolution image underneath is already
// decoded and uses the same centered cover crop as this grid.
function samplePhoto(image: HTMLImageElement) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 54;
  const w = image.naturalWidth,
    h = image.naturalHeight;
  const aspect = Math.max(100 / 280, Math.min(420 / 280, h / w));
  const sw = Math.min(w, h / aspect),
    sh = Math.min(h, w * aspect);
  tile.getContext('2d')!.drawImage(image, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, 54, 54);
  return tile;
}

function createPainter(gl: WebGLRenderingContext) {
  const program = gl.createProgram()!;
  function shader(kind: number, source: string) {
    const sh = gl.createShader(kind)!;
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    gl.attachShader(program, sh);
    gl.deleteShader(sh);
  }
  shader(
    gl.VERTEX_SHADER,
    `
    attribute vec2 point;
    varying vec2 uv;
    void main(){ uv=point*vec2(.5,-.5)+.5; gl_Position=vec4(point,0.,1.); }
  `,
  );
  shader(
    gl.FRAGMENT_SHADER,
    `
    precision highp float;
    varying vec2 uv;
    uniform sampler2D photo;
    uniform float t, progress;
    uniform bool sampled;
    mat2 rot(float a){float s=sin(a), c=cos(a);return mat2(c,s,-s,c);}
    float bell(float x){return exp(-x*x);}
    vec3 surface(vec2 p){
      vec2 q;
      float h,shine,a,z;
      // Integer harmonics match position and velocity at both ends of a turn.
      float slow=sin(2.*t)+.48*sin(3.*t);
      p=rot(-.69+.14*sin(6.*t)+.08*sin(t))*p;
      float sweep=.15*sin(7.*t+.65*sin(5.*t))+.06*slow;
      float u=p.x+.065*sin(4.2*p.y+8.*t);
      float d=p.y-sweep+.13*cos(3.9*u+9.*t)+.036*sin(9.*u-5.*t);
      // Diffuse the light across one moving curtain.
      float phase=8.*t+.63*sin(5.*t);
      float fold=7.*u+phase+.64*sin(3.8*u-10.*t);
      float depth=.5+.5*cos(fold);
      float glint=bell(5.*(u-.54*sin(9.*t+.36*sin(11.*t))));
      d+=.047*sin(fold)+.025*cos(4.9*u-8.*t)+.24*sweep;
      float curtain=u+.034*sin(fold)+.055*d*cos(fold);
      float streaks=.5+.3*cos(36.*curtain+7.*t)+.2*sin(74.*curtain-8.*t);
      float edge=d-.038;
      float tail=bell(edge*mix(2.21-.72*depth,4.8,smoothstep(-.09,.12,edge)));
      float rim=bell(edge*7.);
      shine=rim*(.25+.48*glint+.18*depth);
      a=tail*(.555+.28*depth+.14*streaks)+shine*.22;
      z=.26+.5*depth+.24*rim;
      // The grid must travel an exact number of rows before the phase wraps.
      float drift=(144./63.)*(t/6.28318530718);
      q=vec2(curtain+.014*sin(6.*d+8.*t),p.y+.39*d-drift+.018*cos(fold));
      h=4.8*u+4.*d+8.*t+.41*sin(fold)+.33*glint;
      float haze=bell(2.1*edge);
      a=.58*a+.4*haze;
      shine*=.65;
      float focus=-.87+.85*rim;
      q.x+=.028*sin(4.*d-6.*t);
      vec2 cell=fract(q*vec2(57.,63.))-.5;
      float r=.185+.095*z+.032*focus;
      float blur=.16-.082*focus;
      float dotMask=1.-smoothstep(r-blur,r+blur,length(cell));
      vec3 blue=vec3(99.,168.,248.)/255.;
      float shift=sin(h);
      vec3 tint=mix(blue,vec3(.48,.45,.87),max(0.,-shift));
      tint=mix(tint,vec3(.31,.83,.94),max(0.,shift));
      tint=mix(tint,vec3(.76,.89,1.),.26*shine);
      {
        // Keep a blue cast in shadow, with silver on the lit folds.
        float sheen=bell(6.*(edge+.085*cos(fold+6.*t)))*(.48+.52*glint);
        vec3 steel=mix(tint,vec3(.39,.50,.66),.62);
        vec3 silver=mix(vec3(.71,.76,.83),vec3(.99,.99,1.),sheen);
        tint=mix(steel,silver,smoothstep(.22,.94,a+.23*sheen));
      }
      return a*(tint+shine*.17)*(.32+.87*dotMask);
    }
    void main(){
      vec3 color=vec3(.078,.08,.096)+surface(uv-.5);
      float opacity=1.;
      if(progress>0.){
        float front=progress*1.55-.42*uv.x-.08*sin(uv.y*8.+uv.x*4.);
        float tint=smoothstep(-.09,.38,front);
        float fill=smoothstep(.35,.91,front);
        vec2 grid=uv*54.;
        vec3 sampleColor=texture2D(photo,(floor(grid)+.5)/54.).rgb;
        float dots=1.-smoothstep(.21+.55*fill,.34+.55*fill,length(fract(grid)-.5));
        vec3 printColor=sampleColor*(.29+1.06*dots)+.04*dots;
        if(sampled) color=mix(color,printColor,tint);
        opacity=1.-fill;
        if(!sampled) opacity*=1.-tint*(.29+.71*dots);
      }
      gl_FragColor=vec4(color*opacity,opacity);
    }
  `,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, 'point');
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const time = gl.getUniformLocation(program, 't');
  const progress = gl.getUniformLocation(program, 'progress');
  const sampled = gl.getUniformLocation(program, 'sampled');
  return {
    gl,
    sample(image: HTMLImageElement) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, samplePhoto(image));
      gl.uniform1i(sampled, 1);
    },
    draw(phase: number, amount: number) {
      gl.uniform1f(time, phase);
      gl.uniform1f(progress, amount);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.useProgram(null);
      gl.deleteProgram(program);
    },
  };
}

export default function ImageGeneration({ photoUrl, paused, ready, onRevealed }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<ReturnType<typeof createPainter>>(null);
  const finish = useRef(onRevealed);
  finish.current = onRevealed;
  useEffect(() => {
    const gl = canvas.current?.getContext('webgl', { antialias: false, alpha: true });
    if (!gl) return;
    const renderer = createPainter(gl);
    painter.current = renderer;
    return () => {
      renderer?.dispose();
      painter.current = null;
    };
  }, []);
  useEffect(() => {
    const renderer = painter.current;
    if (!renderer || !photoUrl || paused) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        renderer.sample(image);
      } catch {
        // If the source forbids pixel access, reveal the original through the dots.
      }
    };
    image.src = photoUrl;
    return () => {
      image.onload = null;
    };
  }, [photoUrl, paused]);
  useEffect(() => {
    const renderer = painter.current;
    const element = canvas.current!;
    const now = performance.now();
    let frame = 0;
    function tick(t: number) {
      const amount = ready ? Math.min(1, Math.max(0, (t - now) / 1650)) : 0;
      if (renderer && !renderer.gl.isContextLost()) {
        renderer.draw(fogPhase(t), amount);
      } else {
        element.style.background =
          'radial-gradient(ellipse at 38% 40%, #ccd4df, #455570 44%, #141519 80%)';
        element.style.opacity = String(1 - amount);
      }
      if (amount === 1 || (paused && ready)) void finish.current();
      else if (!paused) frame = requestAnimationFrame(tick);
    }
    tick(now);
    return () => cancelAnimationFrame(frame);
  }, [paused, ready]);
  return (
    <canvas
      ref={canvas}
      width={size}
      height={size}
      style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' }}
    />
  );
}
