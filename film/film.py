# The home page's five short films, made from nothing but this file: no stock, no footage of anyone.
#
#   blender -b --factory-startup -P film/film.py -- <scene> <out folder> <first> <last> <step> <width> <height> <samples> <threads>
#
# Amber light is always a hole; teal is everything that's fine. film/make.sh renders and encodes them all.
import math
import os
import random
import sys

import bpy
from mathutils import Vector, noise

FRAMES = 192  # 8 seconds at 24 a second
TEAL, AMBER, INK, FOG = (.16, .80, .62), (1.0, .36, .05), (.012, .022, .032), (.0035, .013, .021)
scene = bpy.context.scene


def link(tree, a, b):
    tree.links.new(a, b)


def mat(name, color=INK, rough=.45, metal=0.0, emit=None, power=0.0, fog=.045, lit=None):
    """A surface that fades into the night with distance. lit(tree) may return a socket that drives the glow."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    n = t.nodes
    p, out = n["Principled BSDF"], n["Material Output"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = power
        if lit:
            link(t, lit(t), p.inputs["Emission Strength"])
    cam, path, mix, air = (n.new("ShaderNode" + x) for x in ("CameraData", "LightPath", "MixShader", "Emission"))
    air.inputs[0].default_value = (*FOG, 1)
    thick = maths(t, "SUBTRACT", 1.0, maths(t, "EXPONENT", maths(t, "MULTIPLY", cam.outputs["View Distance"], -fog)))
    link(t, maths(t, "MULTIPLY", thick, path.outputs["Is Camera Ray"]), mix.inputs[0])
    link(t, p.outputs[0], mix.inputs[1])
    link(t, air.outputs[0], mix.inputs[2])
    link(t, mix.outputs[0], out.inputs[0])
    return m


def maths(t, op, a, b=0.0):
    x = t.nodes.new("ShaderNodeMath")
    x.operation = op
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)):
            x.inputs[i].default_value = v
        else:
            link(t, v, x.inputs[i])
    return x.outputs[0]


def mesh(name, boxes, material, bevel=0.0):
    """One mesh of many boxes: (centre, size) each."""
    verts, faces = [], []
    for (x, y, z), (a, b, c) in boxes:
        k = len(verts)
        verts += [(x + i * a / 2, y + j * b / 2, z + l * c / 2) for i in (-1, 1) for j in (-1, 1) for l in (-1, 1)]
        faces += [tuple(k + q for q in f) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width, b.segments = bevel, 2
    return o


def copy(o, at, turn=0.0):
    c = o.copy()
    c.location, c.rotation_euler = at, (0, 0, turn)
    scene.collection.objects.link(c)
    return c


def lamp(at, look, color, power, size=1.0, tall=None):
    d = bpy.data.lights.new("lamp", "AREA")
    d.color, d.energy, d.size = color, power, size
    if tall:
        d.shape, d.size_y = "RECTANGLE", tall
    o = bpy.data.objects.new("lamp", d)
    o.location = at
    o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)
    o.visible_camera = False
    return o


def camera(lens=35, blur=1.8):
    d = bpy.data.cameras.new("cam")
    d.lens, d.dof.use_dof, d.dof.aperture_fstop = lens, True, blur
    o = bpy.data.objects.new("cam", d)
    scene.collection.objects.link(o)
    scene.camera = o

    def aim(at, look, focus=None):
        o.location = at
        o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        d.dof.focus_distance = (Vector(focus or look) - Vector(at)).length
    return aim


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b)) if isinstance(a, tuple) else a + (b - a) * t


def smooth(a, b, t):
    t = min(1, max(0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def doors():
    """A long corridor of closed doors. One was left open."""
    wall, floor, door, frame = mat("wall", (.04, .062, .075), .6), mat("floor", (.01, .016, .022), .16), mat("door", (.06, .095, .105), .34, .3), mat("frame", (.05, .07, .08), .3, .8)
    line = mat("line", emit=TEAL, power=7)
    mesh("floor", [((0, 24, -.05), (6, 60, .1))], floor)
    mesh("roof", [((0, 24, 3.25), (6, 60, .1))], wall)
    open_at, step = 13.6, 3.4
    ys = [open_at + step * i for i in range(-4, 12)]
    for side in (-1, 1):
        x = 2.15 * side
        boxes = [((x + .15 * side, 24, 2.85), (.3, 60, .8))]
        boxes += [((x + .15 * side, y + step / 2, 1.22), (.3, step - 1.2, 2.46)) for y in ys]
        mesh("wall", boxes, wall)
        for y in ys:
            mesh("frame", [((x, y - .62, 1.24), (.1, .07, 2.5)), ((x, y + .62, 1.24), (.1, .07, 2.5)), ((x, y, 2.47), (.1, 1.3, .07))], frame, .01)
            mesh("line", [((x - .06 * side, y, 2.62), (.02, .9, .025))], line)
            o = mesh("door", [((0, .59, 1.22), (.06, 1.17, 2.42)), ((-.05, 1.05, 1.1), (.08, .05, .22))], door, .012)
            o.location = (x + .1 * side, y - .59, 0)
            if side < 0:
                o.scale.x = -1
            if side > 0 and y == open_at:
                o.location = (x - .05, y + .59, 0)
                o.scale.y = -1
                o.rotation_euler.z = math.radians(-64)
        lamp((x - .45 * side, 14, 2.7), (x - .1 * side, 14, 0), TEAL, 95, .1, 26)
    mesh("beyond", [((3.6, open_at, 1.4), (.05, 5, 3))], mat("beyond", emit=AMBER, power=5, fog=.01))
    lamp((3.3, open_at + .5, 1.9), (0, open_at - 1.2, 0), AMBER, 900, .8, 1.6)
    aim = camera(40, 1.6)
    return lambda t: aim(lerp((-1.05, 2.2, 1.5), (-.7, 7.0, 1.42), smooth(-.25, 1.25, t)), lerp((.15, 14, 1.35), (.35, 14, 1.3), t), (2, open_at, 1.2))


def racks():
    """A server aisle. One machine is telling strangers too much."""
    random.seed(7)
    body, face = mat("body", (.014, .02, .026), .4, .6), mat("face", (.03, .042, .05), .35, .7)
    clock = []

    def blink(speed, keep, power):
        def lit(t):
            g, n, c, v = (t.nodes.new("ShaderNode" + x) for x in ("NewGeometry", "TexWhiteNoise", "CombineXYZ", "Value"))
            info = t.nodes.new("ShaderNodeObjectInfo")
            clock.append((v, speed))
            link(t, maths(t, "ADD", maths(t, "MULTIPLY", g.outputs["Random Per Island"], 91.7), maths(t, "MULTIPLY", info.outputs["Random"], 53.1)), c.inputs[0])
            link(t, v.outputs[0], c.inputs[1])
            link(t, c.outputs[0], n.inputs["Vector"])
            return maths(t, "MULTIPLY", maths(t, "LESS_THAN", n.outputs["Value"], keep), power)
        return lit
    ok, bad = mat("ok", emit=TEAL, power=1, lit=blink(5, .62, 16)), mat("bad", emit=AMBER, power=1, lit=blink(9, .7, 34))
    mesh("floor", [((0, 14, -.05), (8, 40, .1))], mat("floor", (.012, .018, .024), .14))
    mesh("tray", [((x, 14, 2.75), (.5, 40, .06)) for x in (-1.5, 1.5)] + [((x + d, 14, 2.82), (.05, 40, .07)) for x in (-1.5, 1.5) for d in (-.12, 0, .1)], face)
    rack = mesh("rack", [((0, 0, 1.05), (1.0, .66, 2.1))], body, .015)
    units = mesh("units", [((-.51, 0, .14 + .095 * i), (.03, .58, .08)) for i in range(20)], face, .006)
    spots = [((-.53, -.24 + .045 * j + (.2 if j > 3 else 0), .14 + .095 * i), (.012, .02, .012)) for i in range(20) for j in range(7) if random.random() < .72]
    leds = {False: mesh("leds", spots, ok), True: mesh("alarm", spots, bad)}
    for side in (-1, 1):
        for i in range(17):
            at, turn = (1.62 * side, .35 + .7 * i, 0), 0 if side > 0 else math.pi
            wrong = side > 0 and i == 9
            copy(rack, at, turn), copy(units, at, turn), copy(leds[wrong], at, turn)
    for o in (rack, units, *leds.values()):
        o.location.z = -50
    lamp((0, 5, 2.9), (0, 5, 0), TEAL, 26, .3, 14)
    glow = lamp((.75, 6.65, 1.2), (1.6, 6.65, 1.1), AMBER, 30, .5, 1.6)
    aim = camera(32, 1.2)

    def at(t):
        for v, speed in clock:
            v.outputs[0].default_value = math.floor(t * FRAMES / 24 * speed)
        glow.data.energy = 26 + 16 * math.sin(t * 21)
        aim(lerp((-.55, -1.3, 1.25), (-.2, 2.3, 1.42), smooth(-.25, 1.25, t)), (.62, 7, 1.2), (1.1, 6.6, 1.2))
    return at


def app():
    """A phone app taken apart, layer by layer, while a line of light reads it."""
    glass, plate, dim = mat("glass", (.02, .035, .045), .12, .2, fog=.02), mat("plate", (.045, .07, .08), .3, .5, fog=.02), mat("dim", (.02, .05, .05), .4, emit=TEAL, power=.55, fog=.02)
    scan, wrong = mat("scan", emit=TEAL, power=9, fog=0), mat("wrong", (.05, .05, .05), .4, emit=AMBER, power=0, fog=.02)
    root = bpy.data.objects.new("root", None)
    scene.collection.objects.link(root)
    parts = []

    def add(z, boxes, material, bevel=.02):
        o = mesh("part", boxes, material, bevel)
        o.parent, o.location.z = root, z
        parts.append(o)
        return o
    add(-1.5, [((0, 0, 0), (2.1, 4.3, .14))], glass, .06)
    add(-1.5, [((x, y, .1), (.36, .5, .1)) for x in (-.65, -.1, .5) for y in (-1.4, -.5, .5, 1.4)], plate)
    add(-.75, [((0, 0, 0), (2.0, 4.1, .05))], glass, .03)
    add(-.75, [((-.45, 1.5 - .42 * i, .05), (.9 - .13 * (i % 3), .09, .03)) for i in range(8)] + [((.62, 1.5 - .42 * i, .05), (.3, .09, .03)) for i in range(8)], dim, .01)
    add(0, [((0, 0, 0), (2.0, 4.1, .05))], glass, .03)
    add(0, [((-.5, 1.3, .06), (.8, 1.0, .06)), ((.5, 1.3, .06), (.8, 1.0, .06)), ((0, -1.3, .06), (1.8, .9, .06)), ((-.5, .05, .06), (.8, 1.0, .06))], plate)
    hole = add(0, [((.5, .05, .07), (.8, 1.0, .08))], wrong)
    add(.75, [((0, 0, 0), (2.0, 4.1, .04))], glass, .03)
    add(.75, [((0, 1.72, .05), (1.7, .28, .04)), ((0, -1.75, .05), (1.2, .3, .04))], dim, .03)
    add(.75, [((0, .75 - .62 * i, .04), (1.7, .46, .03)) for i in range(4)], plate, .02)
    bar = mesh("bar", [((0, 0, z), (2.36, .005, .005)) for z in (-1.68, 1.0)] + [((x, 0, -.34), (.005, .005, 2.68)) for x in (-1.18, 1.18)], scan)
    bar.parent = root
    beam = lamp((0, 0, 0), (0, 0, -1), TEAL, 60, 2.6, .1)
    beam.parent = root
    mesh("ground", [((0, 0, -4.2), (60, 60, .1))], mat("ground", (.008, .013, .018), .3, fog=.05))
    lamp((-6, 3, 5), (0, 0, 0), TEAL, 900, 3), lamp((5, -5, 1.5), (0, 0, 0), (.5, .75, .9), 170, 2)
    warm = lamp((3.2, -.6, 1.2), (.5, 0, 0), AMBER, 0, .7)
    aim = camera(50, 2.2)
    dark = wrong.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]

    def at(t):
        y = lerp(2.5, -2.5, smooth(.06, .9, t))
        bar.location.y, beam.location = y, (0, y, 1.2)
        found = smooth(.42, .54, t)
        dark.default_value, warm.data.energy = 11 * found, 150 * found
        root.rotation_euler = (math.radians(-3), math.radians(5), math.radians(lerp(20, 40, t)))
        aim((1.5, -10.2, 5.4), (-1.75, 0, -.5), (0, -.8, 0))
    return at


def wall():
    """A gap in a wall, and the block that closes it."""
    random.seed(11)
    stone = mat("stone", (.05, .068, .078), .62, fog=.03)
    w, h = 1.5, .62
    gap = (1, 1)
    block = mesh("block", [((0, 0, 0), (w - .022, .7, h - .016))], stone, .03)
    for row in range(-6, 8):
        for col in range(-8, 9):
            if (col, row) != gap:
                copy(block, ((col + .5 * (row % 2)) * w, random.uniform(-.05, .05), row * h))
    cx, cz = (gap[0] + .5 * (gap[1] % 2)) * w, gap[1] * h
    behind = lamp((cx, 2.6, cz + .25), (cx, 0, cz - .1), AMBER, 520, 1.6, .9)
    fire = mat("fire", emit=AMBER, power=1.5, fog=0)
    mesh("fire", [((0, 3, 0), (30, .05, 14))], fire)
    seam = mat("seam", emit=TEAL, power=0, fog=0)
    e = .012
    mesh("seam", [((cx, -.37, cz + s * h / 2), (w, e, e)) for s in (-1, 1)] + [((cx + s * w / 2, -.37, cz), (e, e, h)) for s in (-1, 1)], seam)
    lamp((-7, -7, 6), (0, 0, 0), TEAL, 620, 3)
    ring = lamp((cx, -1.6, cz), (cx, 0, cz), TEAL, 0, 1.4)
    aim = camera(42, 1.8)
    glow = seam.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
    leak = fire.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]

    def at(t):
        k = smooth(.1, .66, t)
        block.location = (cx, lerp(-3.4, 0, k), cz + .05 * math.sin(k * math.pi))
        block.rotation_euler = (math.radians(lerp(16, 0, smooth(.1, .58, t))), math.radians(lerp(-9, 0, smooth(.1, .58, t))), math.radians(lerp(26, 0, smooth(.1, .58, t))))
        shut = smooth(.62, .74, t)
        leak.default_value, behind.data.energy = 1.5 * (1 - shut), 520 * (1 - shut)
        glow.default_value, ring.data.energy = 26 * shut * (1 - .5 * smooth(.76, 1, t)), 60 * shut
        aim(lerp((-1.0, -8.2, 1.5), (-.35, -7.3, 1.2), smooth(-.2, 1.2, t)), (cx - 1.35, 0, cz - .15), (cx, -.4, cz))
    return at


def city():
    """A town at the foot of a volcano, switching on street by street: teal as the light arrives, then ordinary lamplight."""
    random.seed(503)
    front, BX, BY = [], 4.6, 5.52  # the wave of light; distance between streets

    def wave(late):
        """How long ago the light reached this spot, and how bright that makes it."""
        def lit(t, strength=1.0, tint=True):
            n = t.nodes
            g, flat, reach, v = (n.new("ShaderNode" + x) for x in ("NewGeometry", "VectorMath", "VectorMath", "Value"))
            front.append(v)
            flat.operation, reach.operation = "MULTIPLY", "LENGTH"
            flat.inputs[1].default_value = (1, 1, 0)
            link(t, g.outputs["Position"], flat.inputs[0])
            link(t, flat.outputs[0], reach.inputs[0])
            behind = maths(t, "SUBTRACT", maths(t, "SUBTRACT", v.outputs[0], reach.outputs["Value"]), maths(t, "MULTIPLY", g.outputs["Random Per Island"], late))
            on = maths(t, "MINIMUM", maths(t, "MAXIMUM", maths(t, "MULTIPLY", behind, 1.4), 0.0), 1.0)
            fresh = maths(t, "EXPONENT", maths(t, "MULTIPLY", maths(t, "MAXIMUM", behind, 0.0), -.28))
            if tint:
                mix = n.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.inputs[6].default_value, mix.inputs[7].default_value = (1.0, .66, .30, 1), (*TEAL, 1)
                link(t, fresh, mix.inputs[0])
                link(t, mix.outputs[2], n["Principled BSDF"].inputs["Emission Color"])
            return maths(t, "MULTIPLY", on, maths(t, "ADD", strength, maths(t, "MULTIPLY", fresh, strength * 2.6)))
        return lit

    def streets(t):
        """The ground glows along the streets."""
        n = t.nodes
        g, xyz = n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeSeparateXYZ")
        link(t, g.outputs["Position"], xyz.inputs[0])
        near = [maths(t, "EXPONENT", maths(t, "MULTIPLY", maths(t, "PINGPONG", xyz.outputs[k], every / 2), -3.4)) for k, every in ((0, BX), (1, BY))]
        town = maths(t, "MULTIPLY", maths(t, "LESS_THAN", maths(t, "ABSOLUTE", xyz.outputs[0]), 40), maths(t, "LESS_THAN", xyz.outputs[1], 44))
        return maths(t, "MULTIPLY", maths(t, "MULTIPLY", maths(t, "ADD", *near), town), wave(0)(t, .11))

    walls, roofs, panes, lamps = [], [], [], []
    for i in range(-44, 45):
        for j in range(-20, 48):
            if i % 5 == 0 or j % 6 == 0 or random.random() < .12:
                continue
            x, y = i * .92 + random.uniform(-.1, .1), j * .92 + random.uniform(-.1, .1)
            tall = .3 + random.random() * .22 + random.random() ** 9 * 1.1
            a, b = .56 + random.random() * .24, .56 + random.random() * .24
            walls.append(((x, y, tall / 2), (a, b, tall)))
            roofs.append(((x, y, tall + .02), (a + .08, b + .08, .04)))
            for floor in range(1 + int(tall > .75) + int(tall > 1.1)):
                for side in (-1, 1):
                    if random.random() < .42:
                        panes.append(((x + side * a * .24, y - b / 2 - .004, .2 + floor * .36), (.1, .008, .13)))
                if random.random() < .3:
                    panes.append(((x - a / 2 - .004, y + random.uniform(-.12, .12), .2 + floor * .36), (.008, .1, .13)))
    for i in range(-9, 10):
        for j in range(-26, 60):
            lamps.append(((i * BX + .34 * (1 if j % 2 else -1), j * .92 * .9, .74), (.05, .05, .04)))
    for j in range(-3, 8):
        for i in range(-52, 53):
            lamps.append(((i * .84, j * BY + .34 * (1 if i % 2 else -1), .74), (.05, .05, .04)))
    mesh("walls", walls, mat("walls", (.05, .07, .08), .8, fog=.013))
    mesh("roofs", roofs, mat("roofs", (.02, .03, .036), .6, fog=.013))
    mesh("panes", panes, mat("panes", emit=TEAL, power=1, fog=.012, lit=lambda t: wave(7)(t, 1.5)))
    mesh("lamps", lamps, mat("lamps", emit=TEAL, power=1, fog=.01, lit=lambda t: wave(1.2)(t, 4)))
    mesh("land", [((0, 30, -.05), (300, 220, .1))], mat("land", (.012, .02, .025), .7, emit=TEAL, power=1, fog=.013, lit=streets))

    verts, faces, W, H = [], [], 260, 150
    for r in range(H):
        for c in range(W):
            x, y = -75 + 200 * c / (W - 1), 52 + 90 * r / (H - 1)
            dx, dy = x - 24, y - 92
            d, a = math.hypot(dx, dy), math.atan2(dy, dx)
            cone = 23 * max(0, 1 - d / 46) ** 1.45
            gully = noise.ridged_multi_fractal(Vector((math.cos(a) * 3.1, math.sin(a) * 3.1, d * .035)), 1.0, 2.1, 5, 1.0, 2.0) - 1.1
            z = min(cone, 20.6 + .35 * math.sin(a * 3 + 1)) - .75 * gully * min(1, cone / 5) * (1 - cone / 30)
            z += max(0, noise.fractal(Vector((x * .045, y * .045, 4)), 1.0, 2.0, 5) + .25) * 3.4 * min(1, r / 25) * min(1, d / 40)
            verts.append((x, y, z - .5))
    faces = [(r * W + c, r * W + c + 1, (r + 1) * W + c + 1, (r + 1) * W + c) for r in range(H - 1) for c in range(W - 1)]
    me = bpy.data.meshes.new("volcano")
    me.from_pydata(verts, [], faces)
    me.materials.append(mat("rock", (.05, .075, .085), .9, fog=.0065))
    me.shade_smooth()
    scene.collection.objects.link(bpy.data.objects.new("volcano", me))
    lamp((-60, 30, 46), (24, 92, 8), (.35, .78, .82), 105000, 16)
    lamp((95, 135, 34), (24, 92, 14), (.25, .75, .7), 95000, 10)

    def glow(t):
        g, xyz = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeSeparateXYZ")
        link(t, g.outputs["Position"], xyz.inputs[0])
        return maths(t, "ADD", .03, maths(t, "MULTIPLY", .42, maths(t, "EXPONENT", maths(t, "MULTIPLY", xyz.outputs[2], -.055))))
    mesh("sky", [((20, 210, 60), (700, 1, 260))], mat("sky", (0, 0, 0), 1, emit=(.03, .17, .2), power=1, fog=0.0, lit=glow))
    aim = camera(34, 5)

    def at(t):
        for v in front:
            v.outputs[0].default_value = lerp(-1, 62, smooth(-.10, 1.12, t) ** 1.2)
        aim(lerp((-7.0, -19.5, 3.3), (-5.6, -15.5, 4.5), smooth(-.2, 1.2, t)), lerp((5.5, 24, 3.6), (6.2, 24, 4.0), t), (0, 2, 0))
    return at


name, out, first, last, step, width, height, samples, threads = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("night")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (*FOG, 1)
at = {"doors": doors, "racks": racks, "app": app, "wall": wall, "city": city}[name]()
r, c = scene.render, scene.cycles
r.engine = "CYCLES"
r.resolution_x, r.resolution_y = int(width), int(height)
r.image_settings.file_format, r.use_persistent_data = "JPEG", True
r.image_settings.quality = 97
r.threads_mode, r.threads = "FIXED", int(threads)
c.device, c.samples, c.use_denoising, c.denoiser = "CPU", int(samples), True, "OPENIMAGEDENOISE"
c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.sample_clamp_indirect, c.caustics_reflective, c.caustics_refractive = 3, 2, 2, 5, False, False
c.seed, c.use_animated_seed = 1, True
scene.view_settings.look = "AgX - Medium High Contrast"
for f in range(int(first), int(last) + 1, int(step)):
    path = f"{out}/{name}-{f:04}.jpg"
    if os.path.exists(path):
        continue  # a stopped run picks up where it was
    at(f / (FRAMES - 1))
    scene.frame_set(f)
    r.filepath = path
    bpy.ops.render.render(write_still=True)
