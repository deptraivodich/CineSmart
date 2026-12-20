const vertexShader = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(2.0 * uv - 1.0, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
precision highp float;
uniform sampler2D source;
uniform bool horizontal;
in vec2 uv;
out vec4 color;
const float pi = 3.141592653589793;

float lanczos(float distance) {
  float x = abs(distance);
  if (x < 0.0001) return 1.0;
  if (x >= 3.0) return 0.0;
  float angle = pi * x;
  return 3.0 * sin(angle) * sin(angle / 3.0) / (angle * angle);
}

void main() {
  ivec2 size = textureSize(source, 0);
  vec2 point = uv * vec2(size) - 0.5;
  ivec2 axis = horizontal ? ivec2(1, 0) : ivec2(0, 1);
  float coordinate = horizontal ? point.x : point.y;
  float fraction = fract(coordinate);
  ivec2 center = ivec2(floor(point + 0.5));
  if (horizontal) center.x = int(floor(coordinate));
  else center.y = int(floor(coordinate));

  vec3 sum = vec3(0.0);
  float weights = 0.0;
  for (int offset = -2; offset <= 3; offset++) {
    float weight = lanczos(float(offset) - fraction);
    ivec2 pixel = clamp(center + axis * offset, ivec2(0), size - 1);
    sum += weight * texelFetch(source, pixel, 0).rgb;
    weights += weight;
  }
  color = vec4(sum / weights, 1.0);
}`;

function compileShader(gl, kind, source) {
  const shader = gl.createShader(kind);
  if (!shader) throw new Error('WebGL shader unavailable');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw new Error('WebGL shader compilation failed');
  }
  return shader;
}

export function startLanczos(video, { signal, onReady, onError }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'art-video';
  canvas.dataset.lanczos = '1080p';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error('WebGL2 unavailable');

  const frameEvents = ['loadeddata', 'resize', 'seeked', 'playing', 'pause'];
  const canScheduleVideo = typeof video.requestVideoFrameCallback === 'function';
  const resources = [];
  let queuedFrame = null;
  let frameTime = -1;
  let sourceWidth = 0;
  let sourceHeight = 0;
  let rendering = false;

  const track = (resource, dispose) => {
    if (!resource) throw new Error('WebGL resource unavailable');
    resources.push(() => dispose(resource));
    return resource;
  };
  const mirrorLayout = () => {
    canvas.style.cssText = video.style.cssText;
    canvas.style.pointerEvents = 'none';
    canvas.style.display = rendering ? '' : 'none';
  };
  const layout = new MutationObserver(mirrorLayout);
  const onLost = () => onError(new Error('WebGL context lost'));
  const cleanup = () => {
    if (queuedFrame !== null) {
      if (canScheduleVideo) video.cancelVideoFrameCallback(queuedFrame);
      else cancelAnimationFrame(queuedFrame);
    }
    layout.disconnect();
    for (const event of frameEvents) video.removeEventListener(event, onStateChange);
    canvas.removeEventListener('webglcontextlost', onLost);
    for (const release of resources) release();
    canvas.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    signal.removeEventListener('abort', cleanup);
  };

  let draw;
  const render = () => {
    if (signal.aborted || video.readyState < 2 || video.seeking || !video.videoWidth) return;
    try {
      draw();
      frameTime = video.currentTime;
      if (!rendering) {
        rendering = true;
        mirrorLayout();
        onReady();
      }
    } catch (error) {
      onError(error);
    }
  };
  const schedule = () => {
    if (signal.aborted || queuedFrame !== null || video.paused || video.ended) return;
    const next = () => {
      queuedFrame = null;
      if (canScheduleVideo || video.currentTime !== frameTime) render();
      schedule();
    };
    queuedFrame = canScheduleVideo ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next);
  };
  const onStateChange = () => {
    render();
    schedule();
  };

  try {
    const program = track(gl.createProgram(), shader => gl.deleteProgram(shader));
    const vertex = track(compileShader(gl, gl.VERTEX_SHADER, vertexShader), shader => gl.deleteShader(shader));
    const fragment = track(compileShader(gl, gl.FRAGMENT_SHADER, fragmentShader), shader => gl.deleteShader(shader));
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL program linking failed');
    gl.useProgram(program);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const horizontal = gl.getUniformLocation(program, 'horizontal');
    const createTexture = () => {
      const texture = track(gl.createTexture(), value => gl.deleteTexture(value));
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return texture;
    };
    const input = createTexture();
    const intermediate = createTexture();
    const framebuffer = track(gl.createFramebuffer(), value => gl.deleteFramebuffer(value));
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, intermediate, 0);

    draw = () => {
      const { videoWidth: width, videoHeight: height } = video;
      const scale = Math.min(1920 / width, 1080 / height);
      if (scale <= 1) {
        const error = new Error('Source already reaches the target');
        error.code = 'SOURCE_FULL_HD';
        throw error;
      }
      if (width !== sourceWidth || height !== sourceHeight) {
        sourceWidth = width;
        sourceHeight = height;
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        gl.bindTexture(gl.TEXTURE_2D, intermediate);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, canvas.width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          throw new Error('WebGL framebuffer incomplete');
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, input);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, canvas.width, height);
      gl.uniform1i(horizontal, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, intermediate);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1i(horizontal, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    mirrorLayout();
    video.after(canvas);
    layout.observe(video, { attributes: true, attributeFilter: ['style'] });
    for (const event of frameEvents) video.addEventListener(event, onStateChange);
    canvas.addEventListener('webglcontextlost', onLost);
    signal.addEventListener('abort', cleanup, { once: true });
    onStateChange();
  } catch (error) {
    cleanup();
    throw error;
  }
}
