"""Film picker copy by stable stock key. Each entry pairs a scene with a practical tip."""

GUIDE: dict[str, tuple[str, str]] = {
    'night': (
        'Try streetlamps reflected in rain when you want a warm glow around each light.',
        'Ease back on halation until you can see the gaps between the reflections.',
    ),
    'chrome': (
        'Glass towers, steel and wet pavement at blue hour suit these cool, deep shadows.',
        'Lower scan contrast a little if dark windows merge into a single block.',
    ),
    '5219': (
        'Use for faces near table lamps or a stage where bright spotlights share the frame.',
        'Set exposure for the face and let the gentle highlight roll-off soften the lights.',
    ),
    '5203': (
        'Pick this for sunlit landscapes with fine detail in distant trees, rooftops or waves.',
        'Start at 35 mm and keep grain low so delicate textures stay distinct.',
    ),
    'portra': (
        'A versatile first choice for people, travel and everyday scenes in soft daylight.',
        'For a backlit portrait, lift exposure until the eyes are clear. Check skin tones in the print.',
    ),
    'hp5': (
        'Choose this for candid black-and-white portraits on a grey day or beside a window.',
        'Try a small push for stronger contrast, watching for lost detail in dark hair.',
    ),
    'portra160': (
        'Soft contrast and fine grain suit close portraits in open shade or a bright studio.',
        'Try a larger format for smooth skin while keeping the texture of eyelashes and fabric.',
    ),
    'portra800': (
        'Use for grainy portraits at dusk, at dinner or in the last light through a window.',
        'Keep the face bright enough to separate from the background before increasing grain.',
    ),
    'gold': (
        'Warm afternoon light, sandy beaches and family snapshots bring out the golden color.',
        'If the skin already looks amber, move white balance slightly cooler.',
    ),
    'ektar': (
        'Use for saturated daylight color in painted signs, flowers and desert rock.',
        'Check the brightest reds for texture. Strong color can also exaggerate flushed cheeks.',
    ),
    'ultra': (
        'Try fairs, ball games and busy streets where bright reds stand out against blue skies.',
        'A 35 mm frame keeps some snapshot grain visible in open areas of sky.',
    ),
    '5213': (
        'Choose this for a well-lit tungsten set, a theatre rehearsal or a portrait under warm bulbs.',
        'Balance the skin under the main lamp and let daylight through the windows run cool.',
    ),
    '5207': (
        'Try outdoor scenes that move between deep shade and hard sun, like a market under awnings.',
        'Lift exposure for the shaded stalls while checking that the bright canvas still has folds.',
    ),
    '5206': (
        'Use for daylight scenes with neighboring colors, like painted boats against blue water.',
        'Compare with VISION3 250D at the same exposure to see which separates the colors better.',
    ),
    'c200': (
        'Try garden paths, picnics and casual portraits in leafy afternoon shade.',
        'Use a white shirt or pale wall to judge the green cast from nearby foliage.',
    ),
    '400h': (
        'Soft highlights suit outdoor weddings, pale flowers and backlit summer portraits.',
        'Raise exposure in small steps and stop while you can still see lace or petal detail.',
    ),
    'xtra': (
        'Use at dusk when shop windows, streetlights and the last daylight mix in one frame.',
        'Set white balance for the main subject so the different light sources keep their color.',
    ),
    'provia': (
        'Pick this for a natural slide look on daylight travel photos, especially coastlines and snow.',
        'Start with neutral white balance and check cloud detail before brightening the foreground.',
    ),
    'velvia100': (
        'Try bold fall color, mountain sunsets or a flower market under even light.',
        'Adjust exposure in small steps. This vivid slide look leaves little room for bright highlights.',
    ),
    'e100': (
        'Clean whites and crisp contrast suit sails, white buildings and graphic shapes in daylight.',
        'Set exposure by the brightest white surface that needs to show texture.',
    ),
    'k64': (
        'Try a vintage travel slide look on roadside signs, classic cars and sunny main streets.',
        'Choose a frame with one strong color and a clear silhouette that can carry deep shadows.',
    ),
    'trix': (
        'Go for a gritty black-and-white street photograph with hard side light and strong shadows.',
        'Try a push for bolder shapes, then back off if faces lose their middle tones.',
    ),
    '5222': (
        'Use for black-and-white cinema portraits with a single sidelight or a bright doorway.',
        'Try 16 mm for visible texture, or 35 mm to keep the focus on facial expression.',
    ),
    'vista': (
        'Sunny plazas and colorful storefronts suit this early 2000s vacation snapshot look.',
        'Compare with Gold 200 using the same white balance, especially on brick and painted walls.',
    ),
    'eterna': (
        'Subdued contrast suits quiet interiors, dim restaurants and the pool of light beside a bed.',
        'Keep scan contrast gentle to hold the faint color in the corners of the room.',
    ),
    'vivid': (
        'Try a concert, arcade or night market where colored lights are part of the subject.',
        'Check faces under colored lights. Switch to Eterna 500 if the color overwhelms them.',
    ),
    'natura': (
        'Use for available-light snapshots on a late train or in a dim cafe where grain adds atmosphere.',
        'Check the shadows at full size and reduce grain if the original already has heavy noise.',
    ),
    '160c': (
        'Choose this for fashion or group portraits when flat daylight needs stronger contrast.',
        'Watch dark suits and hair. Try Pro 160S if you need a softer transition into shadow.',
    ),
    '160s': (
        'Use for gentle portraits with bright window light falling across one side of the face.',
        'Keep the shadow side open and add just enough scan contrast to define the eyes.',
    ),
    'reala': (
        'Pick this for daylight still lifes with subtle color and fine detail in fabrics or food.',
        'Try a larger format to keep fine grain from competing with a weave or printed pattern.',
    ),
    '5247': (
        'Try this early 1950s interpretation on a brightly lit period portrait or a studio tableau.',
        'Use broad areas of color and simple backgrounds so the coarse texture has room to show.',
    ),
    '5247ii': (
        'Choose a 1970s cinema look for a roadside motel, a diner or a wood-paneled room.',
        'Try a cinema print and balance the light on the people before adjusting the room color.',
    ),
    '5248': (
        'Try this early color cinema interpretation on a sunlit town square or a painted stage set.',
        'Compare with Eastman 5247 on the same scene, paying attention to paint and sky tones.',
    ),
    '5250': (
        'Use for a late 1950s movie feel on a bright seaside promenade or an outdoor dance.',
        'Try a 35 mm cinema print and leave a little detail in the brightest costumes.',
    ),
    '5277': (
        'Low contrast helps with harsh tungsten light, like a bare bulb over a dark workbench.',
        'Set exposure for the tools in shadow, then add contrast until the metal catches the light.',
    ),
    '5293': (
        'Try this vintage tungsten interpretation for a night exterior seen through a lit window.',
        'Balance the warm interior first and keep some of the color difference across the glass.',
    ),
    'exr': (
        'Use for a 1990s cinema look on carefully lit interiors, product shots and studio portraits.',
        'Keep halation low around shiny props so their edges stay clean against dark backgrounds.',
    ),
    'aero': (
        'Try aerial views of farmland, red roofs or exposed rock in hard daylight.',
        'Compare the reds with the original before warming the image, especially on clay and brick.',
    ),
    'vericolor': (
        'Try an eighties family print look on a posed group or a softly lit studio portrait.',
        'Use a paper print and adjust the print balance against a familiar skin tone.',
    ),
    'fp100': (
        'Pick this for a daylight peel-apart print look on window portraits or tabletop studies.',
        'Keep a little tone in pale walls and white objects to suggest the surface of the print.',
    ),
    'instax': (
        'Try close party snapshots, bright outfits and candid faces for an instant print feel.',
        'Lower exposure a touch if flash makes foreheads go white. Highlights run out quickly.',
    ),
    'velvia50': (
        'Use for rich landscape color in moss, autumn leaves or layered hills under soft light.',
        'Try an evenly lit scene so nearby shades of green stay distinct without losing shadow detail.',
    ),
    'infrared': (
        'Try surreal landscapes with green trees against stone buildings, dark water or open sky.',
        'Choose strong visible greens. The effect estimates infrared from color in the photograph.',
    ),
    '100d': (
        'Try a projected home movie look on sunny holidays, bicycle rides and beach scenes.',
        'Select 8 mm for pronounced texture and check the bright sky before raising exposure.',
    ),
    'spectra': (
        'Use for a textured instant print of a living room, a family gathering or a still life.',
        'Keep the composition simple. Small background details can disappear into the grain.',
    ),
    'fp4': (
        'Try quiet black-and-white studies of stone, clouds and weathered wood in raking light.',
        'Keep grain subtle and use scan contrast to bring out the relief in the surface.',
    ),
    '800t': (
        'Use for neon lettering, headlights and shop signs with a conspicuous warm halo at night.',
        'Give bright lights dark space around them and reduce halation if the lettering fills in.',
    ),
    '50d': (
        'Try fine daylight detail with a little glow on chrome, sunlit glass or sparkling water.',
        'Compare with Daylight 50D to see how the glow changes the edges of the reflections.',
    ),
    '400d': (
        'Use for backlit street portraits or late sun through trees with warm light spilling around edges.',
        'Adjust halation while looking at a rim of hair or the gaps between leaves.',
    ),
    'purple': (
        'Choose a green park, vineyard or forest for a dramatic shift from foliage to violet.',
        'Include a familiar neutral object like a stone path to make the color change stand out.',
    ),
    'delta100': (
        'Pick this for precise black-and-white architecture, still lifes and finely patterned surfaces.',
        'Try a larger format and check thin lines at full size before adding more contrast.',
    ),
    'delta400': (
        'Try black-and-white portraits of performers, commuters or dancers in changing light.',
        'Set exposure for the gesture you want to read, like a lit hand against a dark coat.',
    ),
    'panf': (
        'Use for smooth black-and-white skies, sculptural portraits and long exposures of water.',
        'Keep grain near its default and ease off contrast if subtle grey gradients start to disappear.',
    ),
    'arc': (
        'Try LED strips, monitor light and subway platforms for cobalt shadows and a cyan glow.',
        'Look for a bright line against darkness. Lower halation until the light has a clear white core.',
    ),
    'ember': (
        'Try a single lamp for a copper glow. Under mixed light, blue screens stay cool beside warm highlights.',
        'Meter for the lit side of a face. In window light, look for quiet whites and cooler shadows.',
    ),
    'disposable': (
        'Take it to a party, a beach or a street fair for casual snapshots with visible grain.',
        'Use flash up close at night. Keep faces near the center where the lens is brightest.',
    ),
}
