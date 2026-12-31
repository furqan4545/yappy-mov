# Makes the things of the first film in Blender, sharp enough to stand big in the picture: camera, deck (the top of a record player), arm, vinyl, notea,
# noteb, notec. clapper, lamp and scissors are written down too, but were never rendered: so far the film takes icons for the clapper and the scissors.
#   blender -b -P dev/first/props.py -- <what> <out.png> 200
# dev/first/pack.py makes them small and puts them into kit/first/pictures.
import bpy, math, sys
from mathutils import Vector
what, out, samples = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def srgb(h):
    h = h.lstrip('#'); c = [int(h[k:k+2], 16) / 255 for k in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
def mat(name, colour, rough=.4, metal=0, coat=.4, emit=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = srgb(colour); p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal; p.inputs['Coat Weight'].default_value = coat; p.inputs['Coat Roughness'].default_value = .18
    if emit: p.inputs['Emission Color'].default_value = srgb(colour); p.inputs['Emission Strength'].default_value = emit
    return m
BODY, DARK, SILVER = mat('body', '#4a4f6e', .42), mat('dark', '#23263a', .38), mat('silver', '#d9dce8', .24, .9, 0)
YELLOW, RED = mat('yellow', '#ffcf2e', .35), mat('red', '#ff3b3b', .3, emit=2.5)
REEL, GLASS = mat('reel', '#6b7196', .36), mat('glass', '#2438c8', .06, 0, 1)

def done(o, m, bevel=0, seg=5):
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'
    for f in o.data.polygons: f.use_smooth = True
    return o
def box(x, y, z, sx, sy, sz, m, bevel=.06, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=(x, y, z), rotation=rot); o = bpy.context.object; o.scale = (sx/2, sy/2, sz/2)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return done(o, m, bevel)
def cyl(a, b, r, m, bevel=.03, r2=None, n=96):
    a, b = Vector(a), Vector(b); d = b - a
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=d.length, location=(a+b)/2)
    else: bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r2, depth=d.length, location=(a+b)/2)
    o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return done(o, m, bevel)
def ring(at, r, thick, m, axis='Y'):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, location=at, major_segments=96, minor_segments=24)
    o = bpy.context.object
    if axis == 'Y': o.rotation_euler = (math.pi/2, 0, 0)
    if axis == 'X': o.rotation_euler = (0, math.pi/2, 0)
    return done(o, m)

if what == 'camera':
    # x goes to the lens, y away from us, z up
    box(0, 0, 0, 2.1, .95, 1.25, BODY, .16)
    box(-.1, -.5, -.02, 1.35, .1, .8, DARK, .05)
    cyl((-.45, -.5, 0), (-.45, -.62, 0), .27, YELLOW, .04)
    cyl((-.45, -.6, 0), (-.45, -.66, 0), .1, DARK, .02)
    for k in range(3): cyl((.12 + k*.2, -.53, -.2), (.12 + k*.2, -.6, -.2), .065, SILVER, .015)
    for k in range(4): box(.32, -.555, .22 - k*.075, .44, .03, .028, BODY, .01)
    # the lens
    cyl((1.0, 0, .02), (1.3, 0, .02), .46, DARK, .05); cyl((1.28, 0, .02), (1.72, 0, .02), .39, BODY, .04)
    cyl((1.42, 0, .02), (1.52, 0, .02), .415, YELLOW, .015)
    cyl((1.7, 0, .02), (2.02, 0, .02), .46, DARK, .05, .56); ring((2.02, 0, .02), .53, .045, SILVER, 'X')
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.52, location=(1.9, 0, .02), segments=64, ring_count=32); g = bpy.context.object; g.scale = (.34, 1, 1); done(g, GLASS)
    # the sun shade
    box(2.12, 0, .585, .34, 1.02, .07, DARK, .025, (0, math.radians(12), 0))
    # two reels
    for x, z, r in ((-.62, 1.32, .72), (.72, 1.24, .62)):
        cyl((x, -.2, z), (x, .2, z), r, REEL, .07); cyl((x, -.23, z), (x, .23, z), r*.985, DARK, .02); ring((x, -.24, z), r*.94, .055, REEL)
        for k in range(5):
            a = k*2*math.pi/5 + .3; cyl((x + math.cos(a)*r*.55, -.27, z + math.sin(a)*r*.55), (x + math.cos(a)*r*.55, -.2, z + math.sin(a)*r*.55), r*.2, SILVER, .02)
        cyl((x, -.33, z), (x, .2, z), r*.17, YELLOW, .03)
    # eyepiece, handle, light
    cyl((-1.0, -.12, .28), (-1.5, -.12, .36), .15, DARK, .03); cyl((-1.46, -.12, .355), (-1.62, -.12, .38), .2, DARK, .06)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.075, location=(.86, -.5, .42)); done(bpy.context.object, RED)
    # tripod
    cyl((0, 0, -.6), (0, 0, -.82), .34, DARK, .04); cyl((0, 0, -.8), (0, 0, -1.12), .2, SILVER, .03)
    for a in (-100, 20, 140):
        d = Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0)); top = Vector((0, 0, -1.0)) + d*.16
        mid = top + d*.55 + Vector((0, 0, -1.35)); low = top + d*1.02 + Vector((0, 0, -2.5))
        cyl(top, mid, .1, DARK, .03); cyl(mid - (mid-top)*.05, low, .065, SILVER, .02); cyl(mid + (mid-top)*.04, mid - (mid-top)*.05, .125, YELLOW, .02)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.1, location=low); done(bpy.context.object, DARK)
    cyl((-.2, .1, -.72), (-1.25, -.5, -1.05), .045, SILVER, .01); cyl((-1.02, -.37, -.98), (-1.36, -.565, -1.09), .08, DARK, .03)
    eye, aim, size, lens = (4.9, -9.2, 2.1), (.3, 0, -.86), (1000, 1400), 60
elif what in ('clapper', 'lamp', 'scissors'):
    def group(objects, at=(0, 0, 0), rot=(0, 0, 0)):
        bpy.context.view_layer.update(); e = bpy.data.objects.new('g', None); S.collection.objects.link(e)
        for o in objects: o.parent = e
        e.location = at; e.rotation_euler = rot; return e
    def slab(points, y, thick, m, bevel=.02):
        """A flat piece, seen from the front: its corners as x, z."""
        n = len(points); v = [(x, y - thick/2, z) for x, z in points] + [(x, y + thick/2, z) for x, z in points]
        me = bpy.data.meshes.new('slab'); me.from_pydata(v, [], [list(range(n)), list(range(2*n - 1, n - 1, -1))] + [[k, n + k, n + (k+1) % n, (k+1) % n] for k in range(n)]); me.update(); me.validate()
        o = bpy.data.objects.new('slab', me); S.collection.objects.link(o); bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
        return done(o, m, bevel)
    WHITE, CORAL, WARM = mat('white', '#f3f5ff', .4), mat('coral', '#ff6f4e', .3), mat('warm', '#ffe9a8', .3, emit=7)
if what == 'clapper':
    box(0, 0, -.42, 3.3, .2, 2.0, BODY, .1)
    for z in (.16, -.32, -.8): box(0, -.11, z, 3.0, .03, .045, WHITE, .01)
    for x, z in ((-.55, -.08), (.55, -.08), (.1, -.56)): box(x, -.11, z, .045, .03, .46, WHITE, .01)
    box(-1.03, -.115, -.08, .62, .04, .2, YELLOW, .03); box(.02, -.115, -.08, .5, .04, .2, CORAL, .03); box(1.06, -.115, -.08, .55, .04, .2, WHITE, .03)
    box(-.75, -.115, -.56, 1.1, .04, .18, WHITE, .03); box(.8, -.115, -.56, .9, .04, .18, YELLOW, .03); box(0, -.115, -1.08, 2.4, .04, .16, REEL, .03)
    def stick(z):
        out = [box(0, 0, z, 3.3, .24, .42, DARK, .05)]
        for k in range(5): x = -1.32 + k*.62; out.append(slab([(x, z - .2), (x + .3, z - .2), (x + .52, z + .2), (x + .22, z + .2)], -.115, .04, WHITE, .008))
        return out
    stick(.82)
    up = stick(.22)
    for o in up: o.location.x += 1.55
    group(up, (-1.55, 0, 1.05), (0, -math.radians(24), 0))
    cyl((-1.5, -.2, 1.05), (-1.5, .16, 1.05), .15, YELLOW, .03)
    eye, aim, size, lens = (2.6, -11, 2.2), (.02, 0, .3), (1000, 1000), 80
elif what == 'lamp':
    # it looks along -y, then the whole head is turned down to the phone
    head = [cyl((0, 1.0, 0), (0, -.35, 0), .82, BODY, .08), cyl((0, 1.12, 0), (0, .95, 0), .6, DARK, .05), cyl((0, -.3, 0), (0, -.48, 0), .92, DARK, .05), cyl((0, -.44, 0), (0, -.5, 0), .78, WARM, .02), ring((0, -.5, 0), .8, .05, SILVER)]
    for k in range(4): head.append(cyl((0, .15 + k*.2, 0), (0, .23 + k*.2, 0), .86, DARK, .02))
    for k in range(4):
        q = k*math.pi/2; w, h = (.72, .82); pts = [Vector((-w*.72, 0, 0)), Vector((w*.72, 0, 0)), Vector((w, 0, h)), Vector((-w, 0, h))]
        d = slab([(p.x, p.z) for p in pts], 0, .05, DARK, .015); d.rotation_euler = (math.radians(38), 0, 0); e = group([d], (math.sin(q)*.9, -.48, math.cos(q)*.9), (0, q, 0)); head.append(e)
    group(head, (0, 0, 0), (math.radians(16), 0, math.radians(-34)))
    for x in (-1.0, 1.0): box(x*.86, .22 - x*.56, -.45, .1, .22, 1.3, SILVER, .03, (0, 0, math.radians(-34)))
    box(0, .22, -1.1, 1.95, .24, .12, SILVER, .04, (0, 0, math.radians(-34)))
    cyl((0, .22, -1.05), (0, .22, -1.4), .16, YELLOW, .04); cyl((0, .22, -1.35), (0, .22, -4.6), .085, SILVER, .02); cyl((0, .22, -2.7), (0, .22, -2.95), .15, DARK, .04)
    for a in (-95, 25, 145):
        d = Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0)); b = Vector((0, .22, -3.7)); cyl(b, b + d*1.25 + Vector((0, 0, -1.15)), .06, DARK, .02); cyl(b + Vector((0, 0, -.55)), b + d*.62 + Vector((0, 0, -.57)), .035, SILVER, .01)
    cyl((0, .22, -3.62), (0, .22, -3.82), .15, YELLOW, .03)
    eye, aim, size, lens = (-2.2, -13, 1.4), (0, 0, -1.75), (900, 1400), 62
elif what == 'scissors':
    for side, y in ((1, -.06), (-1, .06)):
        half = [slab([(-.05, -.55), (.3, -.45), (.33, .3), (.02, 2.75), (-.13, 2.6), (-.2, .1)], 0, .1, SILVER, .025), slab([(-.05, -.5), (.3, -.42), (.12, -1.25), (-.24, -1.2)], 0, .16, CORAL, .05)]
        bpy.ops.mesh.primitive_torus_add(major_radius=.55, minor_radius=.17, location=(-.3, 0, -1.72), major_segments=96, minor_segments=24); o = bpy.context.object; o.rotation_euler = (math.pi/2, 0, 0); o.scale = (.86, 1.15, 1); half.append(done(o, CORAL))
        if side < 0:
            for o in half: o.scale.x *= -1; o.location.x *= -1
        group(half, (0, y, 0), (0, math.radians(17)*side, 0))
    cyl((0, -.2, 0), (0, .16, 0), .15, YELLOW, .03)
    eye, aim, size, lens = (2.2, -12, 1.2), (0, 0, .15), (900, 1100), 74
elif what == 'deck':
    # the top of a record player, seen from above. One unit is 200 dots; the middle of the record lies at (0, 1).
    w = bpy.data.materials.new('wood'); w.use_nodes = True; n = w.node_tree.nodes; l = w.node_tree.links; p = n['Principled BSDF']
    co = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.5, .16, 1); l.new(co.outputs['Object'], mp.inputs['Vector'])
    big = n.new('ShaderNodeTexNoise'); big.inputs['Scale'].default_value = 1.6; big.inputs['Detail'].default_value = 5; big.inputs['Distortion'].default_value = 1.4; l.new(mp.outputs['Vector'], big.inputs['Vector'])
    wv = n.new('ShaderNodeTexWave'); wv.inputs['Scale'].default_value = 1.7; wv.inputs['Distortion'].default_value = 9; wv.inputs['Detail'].default_value = 4; wv.inputs['Detail Scale'].default_value = 1.3; l.new(mp.outputs['Vector'], wv.inputs['Vector'])
    mp2 = n.new('ShaderNodeMapping'); mp2.inputs['Scale'].default_value = (60, 1.6, 1); l.new(co.outputs['Object'], mp2.inputs['Vector'])
    fine = n.new('ShaderNodeTexNoise'); fine.inputs['Scale'].default_value = 1; fine.inputs['Detail'].default_value = 6; l.new(mp2.outputs['Vector'], fine.inputs['Vector'])
    a = n.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'; a.inputs[1].default_value = .45; l.new(wv.outputs['Fac'], a.inputs[0]); m2 = n.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; m2.inputs[1].default_value = .5; l.new(big.outputs['Fac'], m2.inputs[0]); l.new(m2.outputs[0], a.inputs[2])
    b = n.new('ShaderNodeMath'); b.operation = 'MULTIPLY_ADD'; b.inputs[1].default_value = .35; l.new(fine.outputs['Fac'], b.inputs[0]); l.new(a.outputs[0], b.inputs[2])
    r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .28; r.color_ramp.elements[0].color = srgb('#3c2013'); r.color_ramp.elements[1].position = .95; r.color_ramp.elements[1].color = srgb('#a3663a'); e = r.color_ramp.elements.new(.62); e.color = srgb('#744425')
    l.new(b.outputs[0], r.inputs['Fac']); l.new(r.outputs['Color'], p.inputs['Base Color']); p.inputs['Roughness'].default_value = .42; p.inputs['Coat Weight'].default_value = .35; p.inputs['Coat Roughness'].default_value = .2
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0)); o = bpy.context.object; o.scale = (7, 12, 1); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.data.materials.append(w)
    # the platter with its strobe dots
    cyl((0, 1, -.1), (0, 1, .16), 2.46, SILVER, .05, n=256); cyl((0, 1, .1), (0, 1, .2), 2.35, DARK, .03, n=256)
    for k in range(120):
        q = k*2*math.pi/120; cyl((math.cos(q)*2.405, 1 + math.sin(q)*2.405, .1), (math.cos(q)*2.405, 1 + math.sin(q)*2.405, .175), .02, DARK, 0, n=12)
    # where the arm turns
    cyl((2.02, 3.72, -.1), (2.02, 3.72, .1), .6, DARK, .05); ring((2.02, 3.72, .1), .58, .03, SILVER, 'Z')
    # start, a light, and the speed
    cyl((-1.95, -3.95, -.1), (-1.95, -3.95, .1), .46, DARK, .04); cyl((-1.95, -3.95, 0), (-1.95, -3.95, .24), .37, YELLOW, .06)
    cyl((-2.28, 4.3, -.1), (-2.28, 4.3, .06), .13, DARK, .02); bpy.ops.mesh.primitive_uv_sphere_add(radius=.08, location=(-2.28, 4.3, .06)); done(bpy.context.object, RED)
    box(2.05, -3.78, 0, .5, 1.8, .06, DARK, .1); box(2.05, -3.78, .04, .06, 1.5, .05, mat('slot', '#0b0d16', .6), .02)
    for k in range(9): box(1.88, -3.78 + (k-4)*.17, .045, .1 if k % 4 else .16, .02, .02, SILVER, 0)
    box(2.05, -3.6, .16, .34, .26, .22, SILVER, .05); box(2.05, -3.6, .28, .3, .03, .02, YELLOW, .005)
    eye, aim, size, lens = (0, 0, 14), (0, 0, 0), (1140, 2000), 0
elif what.startswith('note'):
    # two notes with a beam, or one with its flag, in soft plastic
    c = {'a': '#ffcf2e', 'b': '#ff6f4e', 'c': '#4cc3ff'}[what[-1]]; m = mat('note', c, .28)
    def headed(x, z):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.62, location=(x, 0, z), segments=64, ring_count=32); h = bpy.context.object; h.scale = (1.16, .8, .9); h.rotation_euler = (0, math.radians(-22), 0); done(h, m)
        cyl((x+.47, 0, z+.1), (x+.47, 0, z+3.1), .2, m, .05)
    if what[-1] != 'b':
        headed(-1.25, -1.6); headed(1.05, -1.2); d = math.atan2(.4, 2.3); box(.37, 0, 1.5, 2.72, .52, .86, m, .16, (0, -d, 0))
    else:
        headed(-.35, -1.6); cu = bpy.data.curves.new('flag', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .24; cu.bevel_resolution = 12
        sp = cu.splines.new('BEZIER'); sp.bezier_points.add(3)
        for q, (co_, r_) in zip(sp.bezier_points, (((.13, 0, 1.36), .85), ((.55, 0, .75), 1.2), ((1.15, 0, .1), 1.1), ((.95, 0, -.75), .35))): q.co = co_; q.radius = r_; q.handle_left_type = q.handle_right_type = 'AUTO'
        ob = bpy.data.objects.new('flag', cu); S.collection.objects.link(ob); cu.materials.append(m)
    eye, aim, size, lens = (2.4, -11, 1.2), (.02, 0, -.12), (640, 640), 72
elif what == 'vinyl':
    v = bpy.data.materials.new('vinyl'); v.use_nodes = True; n = v.node_tree.nodes; l = v.node_tree.links; p = n['Principled BSDF']
    p.inputs['Base Color'].default_value = srgb('#0b0b10'); p.inputs['Roughness'].default_value = .3; p.inputs['Anisotropic'].default_value = .95; p.inputs['Specular IOR Level'].default_value = .9
    t = n.new('ShaderNodeTangent'); t.direction_type = 'RADIAL'; t.axis = 'Z'; l.new(t.outputs[0], p.inputs['Tangent'])
    co = n.new('ShaderNodeTexCoord'); g = n.new('ShaderNodeVectorMath'); g.operation = 'LENGTH'; l.new(co.outputs['Object'], g.inputs[0])
    # the gaps between the songs are smoother
    r = n.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = 'CONSTANT'; r.color_ramp.elements[0].color = (.12,)*3 + (1,); r.color_ramp.elements[1].position = 1; k = n.new('ShaderNodeMath'); k.operation = 'DIVIDE'; k.inputs[1].default_value = 2.4; l.new(g.outputs['Value'], k.inputs[0]); l.new(k.outputs[0], r.inputs[0])
    for a, c in ((.0, .14), (.5, .36), (.62, .16), (.628, .36), (.745, .16), (.753, .36), (.86, .16), (.868, .36), (.965, .12)):
        e = r.color_ramp.elements.new(a); e.color = (c, c, c, 1)
    l.new(r.outputs['Color'], p.inputs['Roughness'])
    s1 = n.new('ShaderNodeMath'); s1.operation = 'MULTIPLY'; s1.inputs[1].default_value = 260; l.new(g.outputs['Value'], s1.inputs[0]); s2 = n.new('ShaderNodeMath'); s2.operation = 'SINE'; l.new(s1.outputs[0], s2.inputs[0])
    bu = n.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = .12; bu.inputs['Distance'].default_value = .01; l.new(s2.outputs[0], bu.inputs['Height']); l.new(bu.outputs[0], p.inputs['Normal'])
    cyl((0, 0, -.03), (0, 0, .03), 2.33, v, .02, n=360)
    eye, aim, size, lens = (0, 0, 14), (0, 0, 0), (960, 960), 0
else:
    # seen from above: the pivot in the upper right, the needle at the lower left end
    pivot = Vector((0, 0, 0))
    cyl((0, 0, -.35), (0, 0, .05), .62, DARK, .06); cyl((0, 0, 0), (0, 0, .34), .42, SILVER, .06); cyl((0, 0, .3), (0, 0, .52), .24, DARK, .04)
    cyl((0, -.0, .42), (0, .95, .42), .1, SILVER, .02); cyl((0, .72, .42), (0, 1.28, .42), .29, DARK, .06); cyl((0, 1.0, .42), (0, 1.07, .42), .3, YELLOW, .01)
    pts = [Vector((0, .5, .42)), Vector((0, -3.4, .4)), Vector((-.42, -4.55, .36))]
    c = bpy.data.curves.new('arm', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = .12; c.bevel_resolution = 12
    s = c.splines.new('BEZIER'); s.bezier_points.add(2)
    for p, q in zip(s.bezier_points, pts): p.co = q; p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('arm', c); S.collection.objects.link(o); c.materials.append(SILVER)
    d = (pts[2] - pts[1]).normalized(); ang = math.atan2(d.y, d.x)
    h = pts[2] + d*.42; box(h.x, h.y, .36, 1.1, .5, .26, DARK, .07, (0, 0, ang)); f = pts[2] + d*.72; box(f.x, f.y, .47, .22, .36, .08, YELLOW, .02, (0, 0, ang))
    eye, aim, size, lens = (0, -1.75, 14), (0, -1.75, 0), (700, 1500), 0

w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.62, .68, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .55
def light(at, to, power, size, col=(1, 1, 1)):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = power; l.size = size; l.color = col
    o = bpy.data.objects.new('l', l); S.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
if what in ('camera', 'clapper', 'lamp', 'scissors') or what.startswith('note'):
    light((-3.5, -6, 6), (0, 0, 0), 950, 4, (1, .97, .92)); light((6, -4, 1.5), (0, 0, 0), 420, 3, (.85, .9, 1)); light((1, 6, 5), (0, 0, .5), 900, 3, (.8, .85, 1)); light((0, -6, -4), (0, 0, -1), 120, 4)
elif what in ('deck', 'vinyl'):
    light((-6, 7, 7), (0, 1, 0), 1500, 3, (1, .95, .88)); light((6, -6, 8), (0, -2, 0), 420, 5, (.85, .9, 1))
else:
    light((-4, 3, 8), (0, -2, 0), 900, 3); light((5, -5, 6), (0, -2, 0), 350, 3, (.8, .88, 1)); light((2, 6, 3), (0, 0, 0), 300, 2)
if what.startswith('note'):
    for l in bpy.data.lights: l.energy *= .5
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co
co.location = eye; co.rotation_euler = (Vector(aim) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
if lens: cam.lens = lens
else: cam.type = 'ORTHO'; cam.ortho_scale = {'deck': 10, 'vinyl': 4.8}.get(what, 7.6)
S.render.engine = 'CYCLES'; S.cycles.samples = int(samples); S.cycles.use_denoising = True
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = True
    S.cycles.device = 'GPU'
except Exception as e: print('no gpu', e)
S.render.film_transparent = what != 'deck'; S.render.resolution_x, S.render.resolution_y = size; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'
S.view_settings.view_transform = 'Standard'; S.view_settings.look = 'None'
S.render.filepath = out; bpy.ops.render.render(write_still=True)
