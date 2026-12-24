from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

QuantityType = Literal["count", "weight", "length", "volume", "surface", "unique"]
HEX = r"^#[0-9a-fA-F]{6}$"  # free color of an item / container / room, e.g. "#1E88E5"


class _Base(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class LoginIn(_Base):
    code: str = Field(min_length=4, max_length=32)


class ItemCreate(_Base):
    name: str = Field(min_length=1, max_length=200)
    identifier: str | None = Field(default=None, max_length=64)
    description: str = Field(default="", max_length=5000)
    quantity_type: QuantityType = "count"
    unit: str | None = Field(default=None, max_length=8)
    color: str | None = Field(default=None, pattern=HEX)
    private: bool = False


class ItemUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    identifier: str | None = Field(default=None, max_length=64)
    description: str | None = Field(default=None, max_length=5000)
    quantity_type: QuantityType | None = None
    unit: str | None = Field(default=None, max_length=8)
    color: str | None = Field(default=None, pattern=HEX)  # null removes the color
    private: bool | None = None


class Reorder(_Base):
    """The new order of rooms / containers: their ids, first to last."""
    ids: list[int] = Field(max_length=5000)


class LooseNoRoom(_Base):
    """The spot for things in the house but in no room (name shown in the client's language)."""
    name: str = Field(min_length=1, max_length=200)


class ContainerCreate(_Base):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    icon: str = Field(default="inventory_2", pattern=r"^[a-z0-9_]{1,40}$")
    color: str = Field(default="#1E88E5", pattern=HEX)
    room_id: int | None = None
    home_room_id: int | None = None      # recommended room
    private: bool = False


class ContainerUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    icon: str | None = Field(default=None, pattern=r"^[a-z0-9_]{1,40}$")
    color: str | None = Field(default=None, pattern=HEX)
    room_id: int | None = None  # send null to take the container out of its room
    home_room_id: int | None = None  # recommended room; send null to remove it
    private: bool | None = None


class RoomCreate(_Base):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    icon: str = Field(default="living", pattern=r"^[a-z0-9_]{1,40}$")
    color: str = Field(default="#1E88E5", pattern=HEX)


class RoomUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    icon: str | None = Field(default=None, pattern=r"^[a-z0-9_]{1,40}$")
    color: str | None = Field(default=None, pattern=HEX)


class PlacementCreate(_Base):
    item_id: int
    container_id: int
    quantity: float = Field(default=1, ge=0, le=1e9)
    location: str | None = Field(default=None, max_length=200)


class PlacementUpdate(_Base):
    quantity: float | None = Field(default=None, ge=0, le=1e9)
    delta: float | None = Field(default=None, ge=-1e9, le=1e9)
    location: str | None = Field(default=None, max_length=200)
    container_id: int | None = None


class PlacementSplit(_Base):
    """Move part of a placement to another container."""
    container_id: int
    quantity: float = Field(gt=0, le=1e9)


PinMode = Literal["numeric", "alnum"]


ICON = r"^[a-z0-9_]{1,40}$"


class PersonGroupIn(_Base):
    """A group of people on "Who are you?" (a family, the neighbours…)."""
    name: str | None = Field(default=None, min_length=1, max_length=60)
    icon: str | None = Field(default=None, pattern=ICON)
    show_head: bool | None = None


class PersonGroupSet(_Base):
    """The group of a person (null: no group)."""
    group_id: int | None = None


class PersonLinkIn(_Base):
    """A link between two people, shown as an icon between their tiles."""
    a: int
    b: int
    icon: str = Field(default="favorite", pattern=ICON)


class PersonLinkIcon(_Base):
    icon: str = Field(pattern=ICON)


class PersonCreate(_Base):
    name: str = Field(min_length=1, max_length=60)
    icon: str = Field(default="person", max_length=40)
    color: str = Field(default="#1E88E5", pattern=HEX)
    pin: str | None = Field(default=None, max_length=32)
    pin_mode: PinMode | None = None


class Palette(_Base):
    """The 4 interface colors (keys of CONFIG.palette in the web client)."""
    primary: str | None = Field(default=None, pattern=HEX)
    secondary: str | None = Field(default=None, pattern=HEX)
    accent: str | None = Field(default=None, pattern=HEX)
    surface: str | None = Field(default=None, pattern=HEX)


class PersonPrefs(_Base):
    """A person's own display. A key sent as null goes back to the default."""
    view: Literal["large", "normal", "compact", "list"] | None = None
    palette: Palette | None = None


class PersonUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    icon: str | None = Field(default=None, max_length=40)
    color: str | None = Field(default=None, pattern=HEX)
    prefs: PersonPrefs | None = None


class PinIn(_Base):
    pin: str | None = Field(default=None, max_length=32)


class PinChange(_Base):
    current_pin: str | None = Field(default=None, max_length=32)
    pin: str | None = Field(default=None, max_length=32)   # null removes the PIN
    pin_mode: PinMode | None = None


class HomeIn(_Base):
    item_id: int
    container_id: int
    location: str = Field(default="", max_length=200)


class HomeUpdate(_Base):
    container_id: int | None = None
    location: str | None = Field(default=None, max_length=200)


class GiveIn(_Base):
    person_id: int | None = None   # null = common pool (everyone, always public)
