import { mesh } from './geometry'
import type { Design } from './models'

const vertex = `#version 300 es
in vec3 position,normal,color;
in float kind;
out vec3 P,N,C;
flat out float K;
out vec3 bary;
uniform vec3 eye,rightAxis,upAxis,center;
uniform float scale,aspect,perspective;
uniform vec2 pan;
void main(){
bary=vec3(gl_VertexID%3==0,gl_VertexID%3==1,gl_VertexID%3==2);
P=position;N=normal;C=color;K=kind;
vec3 p=(position-center)/scale;
float z=dot(p,eye);
float w=1.-perspective*z;
gl_Position=vec4(vec2(dot(p,rightAxis)/aspect,dot(p,upAxis))+pan*w,-z*.12,w);
}`
const fragment = `#version 300 es
precision highp float;
in vec3 P,N,C;
flat in float K;
in vec3 bary;
out vec4 result;
uniform vec3 sun,eye,center;
uniform float night,technical,scale;
uniform sampler2D depthMap;
uniform mat3 light;
uniform float extent;
float noise(vec2 p){return fract(sin(dot(p,vec2(41.13,87.83)))*4375.3);}
void main(){
vec3 n=faceforward(N,-eye,N);
vec3 q=light*(P-center)/extent;
vec3 uv=vec3(q.xy,-q.z*.12)*.5+.5;
float shadow=0.;
for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
shadow+=step(texture(depthMap,uv.xy+vec2(float(i),float(j))/1024.).r+.00028,uv.z)/9.;
}
float direct=max(0.,dot(n,sun))*(1.-shadow*.88);
vec3 base=C;
vec2 u=vec2(P.x+P.z,P.y);
float grain=noise(floor(u*140.))-.5;
if(K==2.)base*=.90+.09*sin(u.x*37.+sin(u.y*3.))+.08*grain;
if(K==3. && abs(n.y)<.1){
vec2 brick=vec2(u.x*3.6+floor(u.y*9.)*.5,u.y*9.);
base*=.86+.22*noise(floor(brick));
if(fract(brick.x)<.032||fract(brick.y)<.08)base=mix(base,vec3(.84,.76,.65),.54);
}
if(K>=4. && abs(n.y)>.3)base*=.95+.05*cos(P.z*(K==5.?31.:65.));
float rough=K==1.?.16:K==4.?.44:.86;
float spec=pow(max(0.,dot(reflect(-sun,n),eye)),2./(rough*rough))*(1.-rough);
vec3 rgb=base*(vec3(.56,.61,.67)+.16*n.y+vec3(.54,.48,.39)*direct)+spec*.35+grain*.026;
rgb*=mix(vec3(1.),vec3(.32,.42,.62),night);
if(K==1.)rgb=mix(mix(rgb,vec3(.72,.83,.89),.09+.52*smoothstep(.65,2.6,P.y)+.3*pow(max(0.,1.-abs(dot(n,eye))),3.)),vec3(1.,.76,.42),night);
rgb*=.83+.17*smoothstep(0.,.55,P.y);
if(technical>.5){
 vec3 edges=smoothstep(vec3(0.),fwidth(bary)*1.1,bary);
 rgb=mix(vec3(.14,.24,.27),vec3(.81,.87,.88)*(.78+.22*direct),min(edges.x,edges.z));
 }
result=vec4(rgb,1.);
}`
export function createRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true })
  if (!context) return null
  const gl = context
  const program = gl.createProgram()
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw Error('Shader indisponible')
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'WebGL')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Programme WebGL indisponible')
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  ;['position', 'normal', 'color', 'kind'].forEach((key, i) => {
    const loc = gl.getAttribLocation(program, key)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, i === 3 ? 1 : 3, gl.FLOAT, false, 40, i * 12)
  })
  const loc = (key: string) => gl.getUniformLocation(program, key)
  const num = (key: string, n: number) => gl.uniform1f(loc(key), n)
  const depth = gl.createTexture(),
    fb = gl.createFramebuffer()
  gl.bindTexture(gl.TEXTURE_2D, depth)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1024, 1024)
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  let scene: ReturnType<typeof mesh> | undefined,
    signature = ''
  const camera = { yaw: 0.56, pitch: 0.38, zoom: 1, x: 0, y: 0, perspective: 1, night: false, tech: false }
  function axes(a: number, b: number) {
    const s = Math.sin(a),
      c = Math.cos(a),
      t = Math.sin(b),
      u = Math.cos(b)
    const eye = [s * u, t, c * u],
      right = [c, 0, -s],
      up = [-s * t, u, -c * t]
    gl.uniform3fv(loc('eye'), eye)
    gl.uniform3fv(loc('rightAxis'), right)
    gl.uniform3fv(loc('upAxis'), up)
    return { eye, right, up }
  }
  function draw() {
    if (!scene || !canvas.clientWidth) return
    const dpr = Math.min(devicePixelRatio, canvas.clientWidth < 600 ? 1.25 : 1.6)
    const w = Math.round(canvas.clientWidth * dpr),
      h = Math.round(canvas.clientHeight * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    if (camera.night) gl.clearColor(0.065, 0.11, 0.19, 1)
    else gl.clearColor(0.88, 0.91, 0.92, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    axes(camera.yaw, camera.pitch)
    num('scale', (scene.size * Math.max(0.55, (0.86 * h) / w)) / camera.zoom)
    num('aspect', w / h)
    num('perspective', (0.28 * camera.perspective) / camera.zoom)
    num('technical', +camera.tech)
    num('night', +camera.night)
    gl.uniform2f(loc('pan'), camera.x, camera.y)
    gl.drawArrays(gl.TRIANGLES, 0, scene.data.length / 10)
  }
  function update(o: Design) {
    const key = JSON.stringify(o)
    if (key === signature) return
    signature = key
    scene = mesh(o)
    gl.bufferData(gl.ARRAY_BUFFER, scene.data, gl.STATIC_DRAW)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.viewport(0, 0, 1024, 1024)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    const { eye, right, up } = axes(-0.86 + (o.angle * Math.PI) / 180, 0.89)
    gl.uniform3fv(loc('sun'), eye)
    gl.uniformMatrix3fv(
      loc('light'),
      false,
      eye.flatMap((v, i) => [right[i] ?? 0, up[i] ?? 0, v]),
    )
    gl.uniform3f(loc('center'), 0, scene.top * 0.36, 0)
    num('extent', scene.size * 1.35)
    num('scale', scene.size * 1.35)
    num('aspect', 1)
    num('perspective', 0)
    gl.uniform2f(loc('pan'), 0, 0)
    gl.drawArrays(gl.TRIANGLES, 0, scene.data.length / 10)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, depth)
    draw()
  }
  let frame = 0
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        draw()
      })
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(canvas)
  return {
    camera,
    draw: schedule,
    drawNow() {
      cancelAnimationFrame(frame)
      frame = 0
      draw()
    },
    update,
    dispose() {
      cancelAnimationFrame(frame)
      resize.disconnect()
      gl.deleteBuffer(buffer)
      gl.deleteTexture(depth)
      gl.deleteFramebuffer(fb)
      gl.deleteProgram(program)
    },
  }
}
