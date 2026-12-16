from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

QuantityType = Literal["count", "weight", "length"]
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


class ItemUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    identifier: str | None = Field(default=None, max_length=64)
    description: str | None = Field(default=None, max_length=5000)
    quantity_type: QuantityType | None = None
    unit: str | None = Field(default=None, max_length=8)
    color: str | None = Field(default=None, pattern=HEX)  # null removes the color


class ContainerCreate(_Base):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    icon: str = Field(default="inventory_2", pattern=r"^[a-z0-9_]{1,40}$")
    color: str = Field(default="#1E88E5", pattern=HEX)
    room_id: int | None = None


class ContainerUpdate(_Base):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    icon: str | None = Field(default=None, pattern=r"^[a-z0-9_]{1,40}$")
    color: str | None = Field(default=None, pattern=HEX)
    room_id: int | None = None  # send null to take the container out of its room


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
