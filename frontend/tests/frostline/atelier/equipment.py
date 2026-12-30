"""Frostline skier equipment, modelled in local metres, facing -Z."""

INK = 0x15263A
RUBBER = 0x091927
SLATE = 0x304754
STEEL = 0x718892
PETROL = 0x146172
PEARL = 0xF5EDE0
GOLD = 0xF1B254
VERMILION = 0xEB3929


def _bands(*colours):
    return lambda i, j, theta: colours[i]


def _ski(plate, bone, low):
    # Rocker, shovel, narrow waist and a stiff, gently kicked tail.
    sections = [
        (-1.070, .139, .023, RUBBER),
        (-1.055, .116, .048, VERMILION),
        (-1.007, .064, .067, VERMILION),
        (-.952, .035, .070, PEARL),
        (-.920, .026, .070, PEARL),
        (-.899, .022, .069, GOLD),
        (-.880, .021, .069, PETROL),
        (-.546, .021, .056, INK),
        (-.040, .021, .046, INK),
        (.345, .021, .053, PETROL),
        (.564, .021, .061, PETROL),
        (.589, .021, .061, GOLD),
        (.615, .021, .062, PEARL),
        (.704, .024, .064, VERMILION),
        (.764, .046, .061, VERMILION),
        (.780, .057, .051, RUBBER),
    ]
    if low:
        sections = [sections[i] for i in (0, 2, 3, 6, 8, 9, 10, 12, 13, 15)]
    plate(bone, sections)


def _boot(loft, tube, bone, side, low):
    # A separate toe jaw and heel release bracket grip the rubber outsole.
    for z, direction in ((-.198, -1), (.112, 1)):
        top = .072 if direction == -1 else .095
        jaw = [
            (.021, .053, .055, z),
            (.037, .056, .052, z),
            (top - .012, .047, .039, z + .008 * direction),
            (top, .035, .036, z + .003 * direction),
        ]
        loft(bone, [jaw[i] for i in (0, 2, 3)] if low else jaw,
             _bands(INK, SLATE, GOLD) if low else _bands(RUBBER, SLATE, INK, GOLD),
             n=5 if low else 8)
    loft(bone, [(.022, .056, .145, -.045), (.037, .065, .151, -.045),
                (.053, .063, .148, -.045)], _bands(RUBBER, STEEL, RUBBER), n=8 if low else 12)
    shell = [
        (.044, .061, .145, -.045),
        (.058, .066, .150, -.046),
        (.079, .065, .146, -.047),
        (.095, .061, .125, -.031),
        (.110, .062, .101, -.010),
        (.140, .059, .081, .002),
    ]
    loft(bone, [shell[i] for i in (0, 2, 3, 5)] if low else shell,
         _bands(INK, SLATE, PETROL, INK) if low else _bands(INK, RUBBER, SLATE, INK, PETROL, PETROL),
         n=8 if low else 12)

    # Forward-canted sleeve above the articulated instep.
    cuff = [
        (.101, .061, .080, .011),
        (.124, .065, .088, .004),
        (.149, .066, .084, .000),
        (.199, .071, .087, -.013),
        (.224, .073, .089, -.019),
        (.235, .067, .081, -.021),
    ]
    loft(bone, [cuff[i] for i in (0, 2, 4, 5)] if low else cuff,
         _bands(INK, PETROL, INK, RUBBER) if low else _bands(INK, SLATE, PETROL, PETROL, INK, RUBBER),
         n=8 if low else 12)
    if not low:
        loft(bone, [(.095, .029, .018, -.091), (.131, .043, .022, -.074),
                    (.211, .037, .016, -.092)], INK, n=8)
        tube(bone, [(0, .132, .090), (0, .162, .080), (0, .206, .074)], .007, GOLD, n=5)
    # The top two buckles wrap the cuff, the lower crosses the sloping instep.
    for y, front, back in ((.109, -.117, .012), (.155, -.094, .011), (.195, -.108, -.005)):
        arc = [
            (-side * .059, y + .009, back), (-side * .057, y + .005, front * .59),
            (-side * .039, y, front * .89), (0, y - .004, front),
            (side * .039, y, front * .89), (side * .059, y + .005, front * .59),
            (side * .067, y + .009, back),
        ]
        if low:
            tube(bone, [arc[i] for i in (1, 3, 5, 6)], .008, PEARL, n=3)
        else:
            tube(bone, arc, .008, PEARL, n=5)
            x, z = side * .052, front * .795
            loft(bone, [(y - .010, .013, .016, z, x), (y, .015, .017, z, x),
                        (y + .012, .013, .016, z, x)], _bands(0xB17841, GOLD, 0xFFDA92), n=5)


def _pole(loft, tube, bone, side, low):
    # Tapered graphite shaft with a steel point and small flared snow basket.
    shaft = [(-1.140, .003, .003), (-1.107, .006, .006), (-1.062, .006, .006),
             (-.854, .007, .007), (-.839, .007, .007), (-.144, .009, .009), (-.066, .010, .010)]
    loft(bone, [shaft[i] for i in (0, 2, 3, 6)] if low else shaft,
         _bands(STEEL, VERMILION, INK, RUBBER) if low else
         _bands(STEEL, SLATE, VERMILION, VERMILION, INK, INK, PETROL), n=4 if low else 7)
    basket = [(-1.087, .010, .010), (-1.077, .019, .019), (-1.072, .042, .042),
              (-1.067, .042, .042), (-1.060, .011, .011)]
    loft(bone, [basket[i] for i in (0, 2, 4)] if low else basket,
         INK if low else _bands(RUBBER, INK, INK, PETROL, INK), n=5 if low else 8)
    grip = [(-.079, .017, .017), (-.074, .021, .021), (-.065, .017, .017),
            (-.030, .015, .016), (.053, .018, .019), (.073, .023, .023), (.082, .016, .016)]
    loft(bone, [grip[i] for i in (0, 2, 4, 6)] if low else grip,
         _bands(GOLD, RUBBER, INK, GOLD) if low else _bands(PETROL, GOLD, INK, RUBBER, RUBBER, INK, GOLD),
         n=5 if low else 8)
    if not low:
        tube(bone, [(0, .070, .014), (side * .030, .046, .040),
                    (side * .043, .013, .052), (side * .037, -.021, .062),
                    (0, -.039, .062), (-side * .036, -.021, .049),
                    (-side * .029, .023, .041), (0, .070, .014)], .005, INK, n=4)


def _glove(loft, tube, bone, side, low):
    palm = [
        (-.044, .016, .017, .009, side * .019),
        (-.034, .026, .031, .010, side * .018),
        (-.016, .034, .037, .011, side * .013),
        (.011, .035, .038, .010, side * .013),
        (.033, .028, .033, .009, side * .015),
        (.044, .018, .022, .008, side * .014),
    ]
    loft(bone, [palm[i] for i in (0, 2, 3, 5)] if low else palm,
         _bands(RUBBER, INK, INK, RUBBER) if low else _bands(RUBBER, INK, SLATE, SLATE, INK, RUBBER),
         n=6 if low else 9)
    # The fingers curl across the front of the grip from the outside edge.
    for i, y in enumerate((.031, .010, -.011, -.031)):
        arc = [
            (side * .034, y, .002), (side * .031, y + .001, -.019),
            (side * .011, y, -.033), (-side * .012, y - .002, -.032),
            (-side * .024, y - .003, -.018 + .002 * i),
        ]
        tube(bone, [arc[j] for j in (0, 2, 4)] if low else arc,
             .0108 - .0005 * i, INK if i < 3 else RUBBER, n=3 if low else 6)
    thumb = [(-side * .012, -.015, .027), (-side * .028, -.006, .018),
             (-side * .034, .008, .003), (-side * .031, .021, -.015),
             (-side * .020, .022, -.028)]
    tube(bone, [thumb[i] for i in (0, 2, 4)] if low else thumb, .013, INK, n=4 if low else 6)
    if not low:
        tube(bone, [(side * .036, .029, -.008), (side * .044, .019, .005),
                    (side * .046, .009, .018), (side * .044, -.012, .019),
                    (side * .038, -.028, .009)], .002, STEEL, n=4)


def equipment(loft, tube, low, plate):
    for suffix, side in (("L", -1), ("R", 1)):
        _ski(plate, "boot" + suffix, low)
        _boot(loft, tube, "boot" + suffix, side, low)
        _pole(loft, tube, "hand" + suffix, side, low)
        _glove(loft, tube, "hand" + suffix, side, low)
