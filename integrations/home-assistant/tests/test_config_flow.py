"""Adding a server: the address and the token are checked against it."""

from homeassistant.config_entries import SOURCE_USER
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType

from custom_components.lithium.const import DOMAIN

from .conftest import CONTROL, KEY, READ


async def _submit(hass: HomeAssistant, url: str, token: str):
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    return await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_URL: url, CONF_TOKEN: token}
    )


async def test_a_working_address_and_token_add_the_server(
    hass: HomeAssistant, lithium
) -> None:
    # Typed without the scheme, with a slash and spaces around the token.
    address = lithium.url.removeprefix("http://") + "/"
    result = await _submit(hass, address, f"  {CONTROL} ")
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Den"
    assert result["data"] == {CONF_URL: lithium.url, CONF_TOKEN: CONTROL}
    assert result["result"].unique_id == KEY
    # The token check never reached an app.
    assert lithium.commands == []
    await hass.async_block_till_done()
    await hass.config_entries.async_unload(result["result"].entry_id)

    # The same server twice is refused.
    again = await _submit(hass, lithium.url, CONTROL)
    assert again["type"] is FlowResultType.ABORT
    assert again["reason"] == "already_configured"


async def test_a_bad_token_says_so(hass: HomeAssistant, lithium) -> None:
    result = await _submit(hass, lithium.url, "lit_revoked")
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "invalid_auth"}


async def test_a_look_only_token_is_refused(hass: HomeAssistant, lithium) -> None:
    result = await _submit(hass, lithium.url, READ)
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "read_only"}


async def test_an_unreachable_server_says_so(
    hass: HomeAssistant, socket_enabled
) -> None:
    # A port nothing listens on.
    result = await _submit(hass, "http://127.0.0.1:9", CONTROL)
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "cannot_connect"}
