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
uniform float night,technical,scale,perspective;
uniform highp sampler2DShadow depthMap;
uniform mat3 light;
uniform float extent;
uniform bool depthPass;
uniform vec4 foundations[8];
uniform int foundationCount;

// Bruit continu en coordonnées métriques, indépendant de la caméra.
float hash(vec2 p){
  vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.x+h.y)*h.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// Filtrer les joints sous le pixel pour éviter le moiré à distance.
float seam(float x,float width){
  float px=max(fwidth(x),.001);
  float dist=abs(fract(x+.5)-.5);
  return (1.-smoothstep(width-px*.5,width+px*.5,dist))*min(1.,2.*width/px);
}
float contact(){
  float d=10.;
  for(int i=0;i<foundationCount;i++){
    vec4 rect=foundations[i];
    d=min(d,length(max(abs(P.xz-rect.xy)-rect.zw,vec2(0.))));
  }
  return 1.-.48*exp(-2.6*d);
}
void main(){
  if(depthPass){result=vec4(1.);return;}
  vec3 n=faceforward(N,-eye,N);
  vec3 q=light*(P-center)/extent;
  vec3 uv=vec3(q.xy,-q.z*.12)*.5+.5;
  float visibility=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    visibility+=texture(depthMap,vec3(uv.xy+vec2(float(i),float(j))*1.3/1024.,uv.z-.00034))/9.;
  }
  if(any(greaterThan(abs(q.xy),vec2(1.)))) visibility=1.;
  float direct=max(0.,dot(n,sun))*visibility;
  if(technical>.5){
    vec3 edges=smoothstep(vec3(0.),fwidth(bary)*1.1,bary);
    result=vec4(mix(vec3(.14,.24,.27),vec3(.81,.87,.88)*(.78+.22*direct),min(edges.x,edges.z)),1.);
    return;
  }

  vec2 u=abs(n.y)>.55 ? P.xz : vec2(abs(n.x)>.5 ? P.z : P.x,P.y);
  float fleck=hash(floor(u*103.))-.5;
  float cloud=noise(u*1.4)-.5;
  float grit=noise(u*18.)-.5;
  vec3 base=C;
  float shine=0.;
  if(K==2.){
    // Lames de bois, fil irrégulier et teinte propre à chaque planche.
    float plank=u.x*6.3;
    float wave=noise(u*vec2(6.,.85));
    float vein=noise(vec2(87.*u.x+3.*wave,u.y*2.));
    base*=.93+.23*(hash(vec2(floor(plank),1.))-.5)+.20*(vein-.5)+.1*fleck;
    base*=1.-.52*seam(plank,.028);
  }else if(K==3. || K==11.){
    bool block=K==11.;
    float row=u.y*(block ? 5. : 9.);
    vec2 b=vec2(u.x*(block ? 2. : 3.6)+.5*mod(floor(row),2.),row);
    float mortar=max(seam(b.x,.025),seam(row,.055));
    base*=.95+(block ? .14 : .37)*(hash(floor(b))-.5)+.16*grit+.14*fleck;
    base=mix(base,block ? vec3(.48,.47,.44) : vec3(.77,.7,.6),.78*mortar);
  }else if(K==4. && abs(n.y)>.25){
    float ridge=P.z*4.;
    float ripple=cos(6.283*ridge)*(1.-smoothstep(.24,.7,fwidth(ridge)));
    base*=.94+.12*ripple-.34*seam(ridge,.048)+.08*grit;
    shine=.2+.19*ripple;
  }else if(K==5. && abs(n.y)>.25){
    float row=(P.x*n.y-P.y*n.x)*3.2;
    float roll=P.z*4.8;
    float arc=cos(6.283*roll)*(1.-smoothstep(.27,.8,fwidth(roll)));
    base*=.95+.15*arc+.21*(hash(floor(vec2(row,roll)))-.5);
    base*=1.-.36*seam(row,.048)-.17*seam(roll,.035);
  }else if(K==6.){
    base*=.94+.13*cloud+.15*grit+.22*fleck+.08*(noise(u*5.)-.5);
    base*=contact();
  }else if(K==7. || K==8. || K==9.){
    base*=.96+.13*cloud+.12*grit+.13*fleck;
    if(K==7.)base*=1.-.2*max(seam(u.x/1.5,.006),seam(u.y/1.5,.006));
    if(K==8.)base*=1.-.18*seam(u.x*1.45,.013);
  }else if(K==10.){
    shine=.32;
  }else{
    base*=.995+.048*cloud+.066*grit+.078*fleck;
  }

  vec3 view=normalize(eye-(P-center)*perspective/scale);
  vec3 ambient=vec3(.54,.60,.69)+.13*n.y;
  vec3 rgb=base*(ambient+vec3(.65,.55,.43)*direct);
  rgb+=shine*pow(max(0.,dot(reflect(-sun,n),view)),25.)*direct;
  rgb*=mix(vec3(1.),vec3(.30,.4,.60),night);
  if(K==1.){
    // Reflet du ciel, de l'horizon et légers plis de voilage derrière le verre.
    vec3 ray=reflect(-view,n);
    float horizon=ray.y+.09+.12*P.y+.055*noise(vec2(ray.x*25.,ray.z*18.));
    vec3 sky=mix(vec3(.70,.82,.89),vec3(.32,.53,.72),smoothstep(.0,.55,horizon));
    vec3 outside=mix(vec3(.19,.26,.27),sky,smoothstep(-.18,.06,horizon));
    float curtain=noise(vec2(u.x*12.,.2*u.y));
    vec3 interior=vec3(.095,.15,.18)+.1*curtain+.12*smoothstep(.48,.52,noise(vec2(u.x*1.6,.1)));
    float fresnel=pow(1.-abs(dot(view,n)),3.);
    rgb=mix(interior,outside,.54+.38*fresnel);
    rgb=mix(rgb,vec3(1.,.76,.45)*(.83+.17*curtain),night);
  }
  if(K!=6.)rgb*=.72+.28*smoothstep(0.,.6,P.y);
  result=vec4(rgb,1.);
}
`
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
    gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  let scene: ReturnType<typeof mesh> | undefined,
    signature = ''
  const camera = { yaw: 0.56, pitch: 0.31, zoom: 1, x: 0, y: 0, perspective: 1, night: false, tech: false }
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
    num('scale', (scene.size * Math.max(0.58, (0.9 * h) / w)) / camera.zoom)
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
    gl.uniform1i(loc('depthPass'), 1)
    gl.uniform1i(loc('foundationCount'), scene.footprints.length)
    gl.uniform4fv(loc('foundations[0]'), scene.footprints.flat())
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
    gl.uniform1i(loc('depthPass'), 0)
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
