"""1:1 Python port of hardware-tracker's SMART report parser.

Supports:
- smartctl -a -j JSON (NVMe health log and ATA attribute tables)
- smartctl -a plain text
- Single- and multi-drive CrystalDiskInfo text exports
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Literal

RawFormat = Literal["smartctl-json", "smartctl-text", "crystaldiskinfo", "unknown"]
HealthStatus = Literal["PASSED", "WARNING", "FAILED", "UNKNOWN"]


@dataclass
class ParsedSmartResult:
    raw_format: RawFormat = "unknown"
    health_status: HealthStatus = "UNKNOWN"
    model: str | None = None
    serial_number: str | None = None
    capacity_gb: float | None = None
    temperature_c: float | None = None
    power_on_hours: int | None = None
    power_cycle_count: int | None = None
    wear_level_pct: float | None = None
    reallocated_sectors: int | None = None
    pending_sectors: int | None = None
    data_units_written_tb: float | None = None
    parsed_attributes: list[dict[str, Any]] = field(default_factory=list)
    raw_block: str = ""


def _compute_health_status(
    *,
    explicit_passed: bool | None,
    explicit_warning: bool = False,
    reallocated: int | None,
    pending: int | None,
    wear_pct: float | None,
    temp_c: float | None,
    media_errors: int | None = None,
) -> HealthStatus:
    if explicit_passed is False or (media_errors is not None and media_errors > 0):
        return "FAILED"
    if (
        explicit_warning
        or (reallocated is not None and reallocated > 0)
        or (pending is not None and pending > 0)
        or (wear_pct is not None and wear_pct >= 80)
        or (temp_c is not None and temp_c >= 60)
    ):
        return "WARNING"
    if explicit_passed is True:
        return "PASSED"
    return "UNKNOWN"


def _parse_int_safe(val: Any) -> int | None:
    if isinstance(val, bool) or val is None:
        return None
    if isinstance(val, (int, float)):
        return int(val)
    if isinstance(val, str):
        cleaned = val.replace(",", "").strip()
        try:
            return int(cleaned)
        except ValueError:
            return None
    return None


def _parse_smartctl_json(obj: dict[str, Any]) -> ParsedSmartResult:
    model = obj.get("model_name") if isinstance(obj.get("model_name"), str) else None
    serial = obj.get("serial_number") if isinstance(obj.get("serial_number"), str) else None

    capacity_gb: float | None = None
    user_cap = obj.get("user_capacity")
    if isinstance(user_cap, dict) and isinstance(user_cap.get("bytes"), (int, float)):
        capacity_gb = round((user_cap["bytes"] / 1e9) * 100) / 100

    smart_status = obj.get("smart_status")
    explicit_passed = (
        smart_status.get("passed")
        if isinstance(smart_status, dict) and isinstance(smart_status.get("passed"), bool)
        else None
    )

    temp_obj = obj.get("temperature")
    temp_c: float | None = (
        float(temp_obj["current"])
        if isinstance(temp_obj, dict) and isinstance(temp_obj.get("current"), (int, float))
        else None
    )

    pot_obj = obj.get("power_on_time")
    power_on_hours: int | None = (
        int(pot_obj["hours"])
        if isinstance(pot_obj, dict) and isinstance(pot_obj.get("hours"), (int, float))
        else None
    )

    power_cycle_count: int | None = (
        int(obj["power_cycle_count"]) if isinstance(obj.get("power_cycle_count"), (int, float)) else None
    )
    wear_pct: float | None = None
    reallocated: int | None = None
    pending: int | None = None
    data_units_written_tb: float | None = None
    media_errors: int | None = None
    attrs: list[dict[str, Any]] = []

    nvme = obj.get("nvme_smart_health_information_log")
    if isinstance(nvme, dict):
        if isinstance(nvme.get("temperature"), (int, float)) and temp_c is None:
            temp_c = float(nvme["temperature"])
        if isinstance(nvme.get("power_on_hours"), (int, float)) and power_on_hours is None:
            power_on_hours = int(nvme["power_on_hours"])
        if isinstance(nvme.get("power_cycles"), (int, float)) and power_cycle_count is None:
            power_cycle_count = int(nvme["power_cycles"])
        if isinstance(nvme.get("percentage_used"), (int, float)):
            wear_pct = float(nvme["percentage_used"])
        if isinstance(nvme.get("media_errors"), (int, float)):
            media_errors = int(nvme["media_errors"])
        if isinstance(nvme.get("data_units_written"), (int, float)):
            # 1 data unit = 1000 * 512 bytes = 512,000 bytes
            data_units_written_tb = round(((nvme["data_units_written"] * 512000) / 1e12) * 100) / 100

        nvme_keys = [
            ("critical_warning", "Critical Warning"),
            ("temperature", "Temperature (°C)"),
            ("available_spare", "Available Spare (%)"),
            ("percentage_used", "Percentage Used (%)"),
            ("power_on_hours", "Power On Hours"),
            ("power_cycles", "Power Cycles"),
            ("unsafe_shutdowns", "Unsafe Shutdowns"),
            ("media_errors", "Media and Data Integrity Errors"),
        ]
        for k, label in nvme_keys:
            if k in nvme and nvme[k] is not None:
                attrs.append({"id": k, "name": label, "value": str(nvme[k])})
        if data_units_written_tb is not None:
            attrs.append(
                {
                    "id": "data_units_written_tb",
                    "name": "Data Written (TB)",
                    "value": f"{data_units_written_tb} TB",
                }
            )

    ata_obj = obj.get("ata_smart_attributes")
    ata_table = ata_obj.get("table") if isinstance(ata_obj, dict) else None
    if isinstance(ata_table, list):
        for row in ata_table:
            if not isinstance(row, dict):
                continue
            attr_id = _parse_int_safe(row.get("id"))
            if attr_id is None:
                continue
            name = str(row.get("name") or f"Attr {attr_id}")
            raw_obj = row.get("raw") if isinstance(row.get("raw"), dict) else {}
            raw_val = raw_obj.get("value") if isinstance(raw_obj.get("value"), (int, float)) else None
            raw_str = str(raw_obj.get("string") if raw_obj.get("string") is not None else (raw_val if raw_val is not None else row.get("value", "")))

            attrs.append(
                {
                    "id": str(attr_id),
                    "name": name,
                    "value": raw_str,
                    "raw": f"norm={row.get('value', '-')} worst={row.get('worst', '-')} thresh={row.get('thresh', '-')}",
                }
            )

            if attr_id == 5 and raw_val is not None:
                reallocated = int(raw_val)
            if attr_id == 197 and raw_val is not None:
                pending = int(raw_val)
            if attr_id in (177, 231, 233) and wear_pct is None:
                norm = row.get("value")
                if isinstance(norm, (int, float)) and 0 <= norm <= 100:
                    wear_pct = float(100 - norm)
            if attr_id == 9 and power_on_hours is None and raw_val is not None:
                power_on_hours = int(raw_val) & 0xFFFFFF
            if attr_id in (194, 190) and temp_c is None and raw_val is not None:
                temp_c = float(int(raw_val) & 0xFF)

    return ParsedSmartResult(
        raw_format="smartctl-json",
        health_status=_compute_health_status(
            explicit_passed=explicit_passed,
            reallocated=reallocated,
            pending=pending,
            wear_pct=wear_pct,
            temp_c=temp_c,
            media_errors=media_errors,
        ),
        model=model,
        serial_number=serial,
        capacity_gb=capacity_gb,
        temperature_c=temp_c,
        power_on_hours=power_on_hours,
        power_cycle_count=power_cycle_count,
        wear_level_pct=wear_pct,
        reallocated_sectors=reallocated,
        pending_sectors=pending,
        data_units_written_tb=data_units_written_tb,
        parsed_attributes=attrs,
    )


def _parse_smartctl_text(raw: str) -> ParsedSmartResult:
    model_m = re.search(r"(?:Device Model|Model Number|Product):\s*(.+)", raw, re.IGNORECASE)
    serial_m = re.search(r"Serial Number:\s*(.+)", raw, re.IGNORECASE)
    cap_m = re.search(r"(?:User Capacity|Total NVM Capacity):\s*[\d,]+\s*(?:bytes\s*)?\[([^\]]+)\]", raw, re.IGNORECASE)
    health_m = re.search(r"SMART overall-health self-assessment test result:\s*(PASSED|FAILED)", raw, re.IGNORECASE)

    capacity_gb: float | None = None
    if cap_m:
        num_m = re.search(r"([\d.]+)\s*(TB|GB|GiB|TiB)", cap_m.group(1).strip(), re.IGNORECASE)
        if num_m:
            val = float(num_m.group(1))
            unit = num_m.group(2).upper()
            capacity_gb = round(val * 1000 * 100) / 100 if unit.startswith("T") else round(val * 100) / 100

    explicit_passed: bool | None = None
    if health_m:
        explicit_passed = health_m.group(1).upper() == "PASSED"

    temp_m = re.search(r"^Temperature:\s*(\d+)\s*Celsius", raw, re.IGNORECASE | re.MULTILINE)
    temp_c = float(int(temp_m.group(1))) if temp_m else None

    poh_m = re.search(r"^Power On Hours:\s*([\d,]+)", raw, re.IGNORECASE | re.MULTILINE)
    power_on_hours = int(poh_m.group(1).replace(",", "")) if poh_m else None

    pcc_m = re.search(r"^Power Cycles:\s*([\d,]+)", raw, re.IGNORECASE | re.MULTILINE)
    power_cycle_count = int(pcc_m.group(1).replace(",", "")) if pcc_m else None

    wear_m = re.search(r"^Percentage Used:\s*(\d+)%", raw, re.IGNORECASE | re.MULTILINE)
    wear_pct = float(int(wear_m.group(1))) if wear_m else None

    data_units_written_tb: float | None = None
    duw_m = re.search(r"^Data Units Written:\s*[\d,]+\s*\[([\d.]+)\s*(TB|GB)\]", raw, re.IGNORECASE | re.MULTILINE)
    if duw_m:
        val = float(duw_m.group(1))
        data_units_written_tb = val if duw_m.group(2).upper() == "TB" else round((val / 1000) * 100) / 100

    reallocated: int | None = None
    pending: int | None = None
    attrs: list[dict[str, Any]] = []

    attr_re = re.compile(
        r"^\s*(\d{1,3})\s+([A-Za-z0-9_-]+)\s+0x[0-9a-fA-F]+\s+\d+\s+\d+\s+\d+\s+\S+\s+\S+\s+\S+\s+(.+)$"
    )
    for line in raw.splitlines():
        m = attr_re.match(line)
        if not m:
            continue
        attr_id = int(m.group(1))
        name = m.group(2)
        raw_val_str = m.group(3).strip()
        first_token = raw_val_str.split()[0] if raw_val_str.split() else ""
        first_int = _parse_int_safe(first_token)
        attrs.append({"id": str(attr_id), "name": name, "value": raw_val_str})

        if attr_id == 5 and first_int is not None:
            reallocated = first_int
        if attr_id == 197 and first_int is not None:
            pending = first_int
        if attr_id == 9 and power_on_hours is None and first_int is not None:
            power_on_hours = first_int
        if attr_id == 12 and power_cycle_count is None and first_int is not None:
            power_cycle_count = first_int
        if attr_id in (194, 190) and temp_c is None and first_int is not None:
            temp_c = float(first_int)

    return ParsedSmartResult(
        raw_format="smartctl-text",
        health_status=_compute_health_status(
            explicit_passed=explicit_passed,
            reallocated=reallocated,
            pending=pending,
            wear_pct=wear_pct,
            temp_c=temp_c,
        ),
        model=model_m.group(1).strip() if model_m else None,
        serial_number=serial_m.group(1).strip() if serial_m else None,
        capacity_gb=capacity_gb,
        temperature_c=temp_c,
        power_on_hours=power_on_hours,
        power_cycle_count=power_cycle_count,
        wear_level_pct=wear_pct,
        reallocated_sectors=reallocated,
        pending_sectors=pending,
        data_units_written_tb=data_units_written_tb,
        parsed_attributes=attrs,
    )


def _parse_crystaldiskinfo(raw: str) -> ParsedSmartResult:
    model_m = re.search(r"^\s*Model\s*:\s*(.+)$", raw, re.IGNORECASE | re.MULTILINE)
    serial_m = re.search(r"^\s*Serial Number\s*:\s*(.+)$", raw, re.IGNORECASE | re.MULTILINE)
    size_m = re.search(r"^\s*Disk Size\s*:\s*([\d.]+)\s*(TB|GB)", raw, re.IGNORECASE | re.MULTILINE)
    health_m = re.search(r"^\s*Health Status\s*:\s*(.+)$", raw, re.IGNORECASE | re.MULTILINE)
    temp_m = re.search(r"^\s*Temperature\s*:\s*(\d+)\s*C", raw, re.IGNORECASE | re.MULTILINE)
    poh_m = re.search(r"^\s*Power On Hours\s*:\s*([\d,]+)\s*hours", raw, re.IGNORECASE | re.MULTILINE)
    poc_m = re.search(r"^\s*Power On Count\s*:\s*([\d,]+)\s*count", raw, re.IGNORECASE | re.MULTILINE)

    capacity_gb: float | None = None
    if size_m:
        val = float(size_m.group(1))
        capacity_gb = round(val * 1000 * 100) / 100 if size_m.group(2).upper() == "TB" else round(val * 100) / 100

    explicit_passed: bool | None = None
    explicit_warning = False
    wear_pct: float | None = None
    if health_m:
        h = health_m.group(1).strip()
        if re.search(r"good", h, re.IGNORECASE):
            explicit_passed = True
            pct_m = re.search(r"(\d+)\s*%", h)
            if pct_m:
                wear_pct = float(100 - int(pct_m.group(1)))
        elif re.search(r"caution", h, re.IGNORECASE):
            explicit_passed = True
            explicit_warning = True
        elif re.search(r"bad", h, re.IGNORECASE):
            explicit_passed = False

    temp_c = float(int(temp_m.group(1))) if temp_m else None
    power_on_hours = int(poh_m.group(1).replace(",", "")) if poh_m else None
    power_cycle_count = int(poc_m.group(1).replace(",", "")) if poc_m else None

    reallocated: int | None = None
    pending: int | None = None
    attrs: list[dict[str, Any]] = []

    line_re = re.compile(r"^\s*([0-9A-Fa-f]{2})\s+\d+\s+\d+\s+[\d_]+\s+([0-9A-Fa-f]{12})\s+(.+)$")
    for line in raw.splitlines():
        m = line_re.match(line)
        if not m:
            continue
        hex_id = m.group(1).upper()
        raw_val = int(m.group(2), 16)
        name = m.group(3).strip()
        attrs.append({"id": hex_id, "name": name, "value": str(raw_val), "raw": m.group(2)})
        if hex_id == "05":
            reallocated = raw_val
        if hex_id == "C5":
            pending = raw_val

    return ParsedSmartResult(
        raw_format="crystaldiskinfo",
        health_status=_compute_health_status(
            explicit_passed=explicit_passed,
            explicit_warning=explicit_warning,
            reallocated=reallocated,
            pending=pending,
            wear_pct=wear_pct,
            temp_c=temp_c,
        ),
        model=model_m.group(1).strip() if model_m else None,
        serial_number=serial_m.group(1).strip() if serial_m else None,
        capacity_gb=capacity_gb,
        temperature_c=temp_c,
        power_on_hours=power_on_hours,
        power_cycle_count=power_cycle_count,
        wear_level_pct=wear_pct,
        reallocated_sectors=reallocated,
        pending_sectors=pending,
        data_units_written_tb=None,
        parsed_attributes=attrs,
    )


def extract_crystaldiskinfo_blocks(raw: str) -> list[str]:
    header_re = re.compile(r"^-{10,}\r?\n\s*\(\d+\)\s+.+\r?\n-{10,}", re.MULTILINE)
    matches = list(header_re.finditer(raw))
    if len(matches) >= 2:
        blocks: list[str] = []
        for i, m in enumerate(matches):
            start = m.start()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(raw)
            block = raw[start:end].strip()
            if re.search(r"^\s*Model\s*:", block, re.IGNORECASE | re.MULTILINE):
                blocks.append(block)
        if blocks:
            return blocks

    model_re = re.compile(r"^\s*Model\s*:", re.IGNORECASE | re.MULTILINE)
    model_matches = list(model_re.finditer(raw))
    if len(model_matches) >= 2:
        blocks = []
        for i, m in enumerate(model_matches):
            start = m.start()
            end = model_matches[i + 1].start() if i + 1 < len(model_matches) else len(raw)
            blocks.append(raw[start:end].strip())
        return blocks

    return [raw]


def parse_smart_data(raw_input: str) -> ParsedSmartResult:
    trimmed = raw_input.strip()
    if not trimmed:
        return ParsedSmartResult(raw_block=raw_input)

    if trimmed.startswith("{"):
        try:
            parsed = json.loads(trimmed)
            if isinstance(parsed, dict):
                res = _parse_smartctl_json(parsed)
                res.raw_block = raw_input
                return res
        except Exception:
            pass

    if re.search(r"CrystalDiskInfo", trimmed, re.IGNORECASE) or (
        re.search(r"^\s*Health Status\s*:", trimmed, re.IGNORECASE | re.MULTILINE)
        and re.search(r"^\s*Model\s*:", trimmed, re.IGNORECASE | re.MULTILINE)
    ):
        res = _parse_crystaldiskinfo(trimmed)
        res.raw_block = raw_input
        return res

    if re.search(r"smartctl|SMART overall-health|SMART/Health Information", trimmed, re.IGNORECASE):
        res = _parse_smartctl_text(trimmed)
        res.raw_block = raw_input
        return res

    fallback = _parse_smartctl_text(trimmed)
    if fallback.model or fallback.serial_number or fallback.parsed_attributes:
        fallback.raw_block = raw_input
        return fallback

    return ParsedSmartResult(raw_block=raw_input)


def parse_smart_data_candidates(raw_input: str) -> list[ParsedSmartResult]:
    trimmed = raw_input.strip()
    if not trimmed:
        return [parse_smart_data(raw_input)]

    if not trimmed.startswith("{") and (
        re.search(r"CrystalDiskInfo", trimmed, re.IGNORECASE)
        or (
            re.search(r"^\s*Health Status\s*:", trimmed, re.IGNORECASE | re.MULTILINE)
            and re.search(r"^\s*Model\s*:", trimmed, re.IGNORECASE | re.MULTILINE)
        )
    ):
        blocks = extract_crystaldiskinfo_blocks(trimmed)
        if len(blocks) > 1:
            candidates: list[ParsedSmartResult] = []
            for block in blocks:
                res = _parse_crystaldiskinfo(block)
                res.raw_block = block
                if res.model or res.serial_number or res.parsed_attributes:
                    candidates.append(res)
            if candidates:
                return candidates

    return [parse_smart_data(raw_input)]


def select_best_smart_candidate(
    candidates: list[ParsedSmartResult],
    *,
    name: str | None = None,
    model: str | None = None,
    serial_number: str | None = None,
    drive_index: int | None = None,
) -> tuple[ParsedSmartResult, int]:
    if drive_index is not None and 0 <= drive_index < len(candidates):
        return candidates[drive_index], drive_index

    if len(candidates) <= 1:
        return candidates[0], 0

    target_serial = (serial_number or "").strip().lower()
    target_tokens = [t for t in re.split(r"[^a-z0-9]+", f"{model or ''} {name or ''}".lower()) if len(t) >= 2]

    best_idx = 0
    best_score = -1
    for idx, cand in enumerate(candidates):
        score = 0
        cand_serial = (cand.serial_number or "").strip().lower()
        cand_model = (cand.model or "").lower()
        if target_serial and cand_serial and target_serial == cand_serial:
            score += 1000
        if cand_model and target_tokens:
            for tok in target_tokens:
                if tok in cand_model:
                    score += 10 if len(tok) >= 4 else 3
        if score > best_score:
            best_score = score
            best_idx = idx

    return candidates[best_idx], best_idx
