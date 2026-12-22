"""Camera rolls for Motion. See docs/STOCKS.md for Kodak's format and stock data.

The picker has its own order. Only the fitted emulsion's existing catalog ID
and the physical camera aperture travel in a grade, keyframe or project.
"""
from dataclasses import dataclass, replace

from . import stocks
from .film_guide import GUIDE as PHOTO_GUIDE
from .model import GATES, Settings


@dataclass(frozen=True)
class Roll:
    key: str
    stock: int
    format: str
    name: str
    description: str
    guide: tuple[str, str]


def _roll(code, emulsion, gate, name, use, tip):
    i = next(i for i, film in enumerate(stocks.CATALOG) if film.key == emulsion)
    film = stocks.CATALOG[i]
    width, height = GATES[gate]
    # Some VISION3 catalog descriptions name the 35 mm sibling explicitly.
    detail = film.description.replace(emulsion, code) if emulsion.isdigit() else film.description
    description = f"Kodak {code} · {gate} · {width:.2f} × {height:.2f} mm. {detail}"
    return Roll(f"cine-{code}", i, gate, name, description, (use, tip))


ROLLS = (
    _roll("7247", "5247ii", "16mm", "16mm · Eastman 7247",
          "For an early 1980s look, try this tungsten negative on a band rehearsal or a room lit by practical lamps.",
          "Try 24 fps if the source permits. Watch the faces as you adjust exposure and leave a little detail in the lamps."),
    _roll("7294", "100d", "Super 8", "Super 8 · Ektachrome 100D",
          "For sunlit holidays and bright clothing. This daylight reversal stock gives the direct color of a projected home movie.",
          "Try 18 fps for a home projector cadence. Check the clouds before lifting exposure on a shaded face."),
    _roll("7203", "5203", "Super 8", "Super 8 · VISION3 50D",
          "For beaches, mountain views and outdoor weddings in full sunlight. The fine grain helps keep detail in a small frame.",
          "Check the brightest surfaces in Split. Try 18 fps for a walk or 24 fps for quicker action."),
    _roll("7213", "5213", "Super 8", "Super 8 · VISION3 200T",
          "For kitchens, parties and rehearsals under warm household lamps.",
          "Set white balance on a face in the main light. Let the daylight from a nearby window stay cooler."),
    _roll("7219", "5219", "Super 8", "Super 8 · VISION3 500T",
          "For neon signs, street lights and concert footage with strong small-format texture.",
          "Use per-shot metering for a changing scene. Watch the shadows in Split before adding grain."),
    _roll("7207", "5207", "Super 16", "Super 16 · VISION3 250D",
          "For handheld documentary work moving between sun and shade.",
          "Lock the meter to the first frame for a continuous take. Try keyframing exposure as you step indoors."),
    _roll("7222", "5222", "Super 16", "Super 16 · Double-X",
          "For black-and-white street scenes, portraits and performances with strong side lighting.",
          "Look for separation between your subject and the background after color disappears. Adjust scan contrast last."),
    _roll("5247", "5247ii", "35mm cine", "35mm · Eastman 5247 II",
          "For the finer texture of an early 1980s theatrical release under tungsten lamps.",
          "Compare with 16mm Eastman 7247 on the same frame to see the effect of a larger negative."),
    _roll("5203", "5203", "35mm cine", "35mm · VISION3 50D",
          "For daylight landscapes, architecture and wide shots with fine texture.",
          "Inspect a bright sky at native size. Use exposure to retain shape in the clouds before adding contrast."),
    _roll("5219", "5219", "35mm cine", "35mm · VISION3 500T",
          "For a night exterior with mixed light sources and a wide range of brightness.",
          "Use the same frame in Super 8 to compare grain scale. Keep an eye on the brightest signs when raising exposure."),
)

# These records are for display only. The engine always receives roll.stock.
CATALOG = stocks.CATALOG + tuple(
    replace(stocks.CATALOG[r.stock], key=r.key, name=r.name, category=r.format,
            description=r.description) for r in ROLLS
)
RECOMMENDED = tuple(r.key for r in ROLLS)
GUIDE = {**PHOTO_GUIDE, **{r.key: r.guide for r in ROLLS}}
# Keep the film speed visible in the narrow grade rail. The library and
# accessible names use the full title, with the gauge on the same line.
STOCKS = stocks.STOCKS + tuple(r.name.partition(" · ")[2] for r in ROLLS)
NOTES = stocks.NOTES + tuple(
    f"{r.format}  ·  {r.key.removeprefix('cine-')}  ·  {stocks.CATALOG[r.stock].process}"
    for r in ROLLS
)
DEFAULT_STOCK = len(stocks.CATALOG)


def grade(index):
    if index < len(stocks.CATALOG):
        return dict(stock=index, format="35mm")
    roll = ROLLS[index - len(stocks.CATALOG)]
    return dict(stock=roll.stock, format=roll.format)


def selected(settings):
    for i, roll in enumerate(ROLLS, len(stocks.CATALOG)):
        if (settings.stock, settings.format) == (roll.stock, roll.format):
            return i
    return settings.stock


def motion_grade(settings):
    """Recover the rendered gate of projects inherited from the photo editor."""
    if settings.format == "35mm" or selected(settings) != settings.stock:
        return settings
    # Old projects could contain a photo gate, including a square 6x6 crop.
    # Motion always developed those at 35mm. New cinema gates require a roll.
    if settings.format in ("8mm", "16mm", "645", "6x6", "6x7", "4x5", "8x10"):
        return replace(settings, format="35mm")
    raise ValueError("Unavailable Motion film and gate combination.")


def initial():
    return replace(Settings.new(), **grade(DEFAULT_STOCK))
