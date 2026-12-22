"""Confirm the approved 2025 household averages against EIA primary data.

python3 scripts/eia.py fair-data-v2.json
Read only. A single JSON result on success, no partial output on errors.
The publisher may renew the historical examples' review dates only. Review
all provider mappings and issue a new baseline before switching survey years.
"""
import csv
import io
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

YEAR = 2025
POWER = "https://www.eia.gov/electricity/data/eia861/"
GAS = "https://www.eia.gov/naturalgas/ngqs/"
URLS = [
    POWER + "zip/f8612025.zip",
    GAS + "all_ng_data.zip",
    "https://www.eia.gov/dnav/ng/ng_cons_heat_a_epg0_vgth_btucf_a.htm",
]
BASELINE = Path(__file__).with_name("eia-2025.json")
TABLES = {
    "electricity": ["https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a"],
    "gas": ["https://www.eia.gov/dnav/ng/ng_pri_sum_a_epg0_prs_dmcf_a.htm", URLS[2]],
}
MIB = 1024 * 1024


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def download(url):
    with urllib.request.urlopen(url, timeout=45) as response:
        require(response.status == 200 and response.url == url, "Unexpected response for " + url)
        size = (28 if url.endswith(".zip") else 2) * MIB
        body = response.read(size + 1)
        length = response.headers.get("Content-Length")
        require(0 < len(body) <= size and (length is None or int(length) == len(body)),
                "Unexpected size for " + url)
        return body


def member(z, filename, limit):
    require(z.namelist().count(filename) == 1, "Missing or duplicated file " + filename)
    require(0 < z.getinfo(filename).file_size <= limit * MIB, "Unexpected size " + filename)
    return z.read(filename)  # Includes CRC verification. Never extract archive paths.


def heat_content(html):
    """Match the year by heading, not by taking the newest column."""
    page = html.decode("latin1")
    years = re.findall(r'<th class="Series5">(\d{4})</th>', page)
    require("(Btu per Cubic Foot)" in page and years.count(str(YEAR)) == 1,
            "EIA heat content units or year changed")
    index = years.index(str(YEAR))
    out = {}
    for row in page.split('<tr class="DataRow">')[1:]:
        link = re.search(r'nga_epg0_vgth_s([a-z]{2})_btucfa\.htm', row)
        if not link:
            continue
        state = link[1].upper()
        values = re.findall(r'class="(?:DataB|Current2)">([^<]*)</td>', row)
        name = re.search(r'class="DataStub1">([^<]+)</td>', row)
        require(name and state not in out and len(values) == len(years),
                "Invalid heat content row " + state)
        require(re.fullmatch(r'(?:\d{3}|1,\d{3})', values[index]), "Invalid Btu/ft³ " + state)
        out[state] = (name[1].strip(), int(values[index].replace(",", "")) / 100)
    require(len(out) == 51, "Incomplete EIA state heat content table")
    return out


def gas_sales(archive, pins):
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        def read(filename):
            buf = member(z, filename, 100)
            return csv.reader(io.TextIOWrapper(io.BytesIO(buf), encoding="latin1"),
                              quoting=csv.QUOTE_NONE)

        companies = read("all_company_176.csv")
        require(next(companies) == ["COMPANY_ID", "ACTIVITY_STATUS", "NAME1"], "EIA-176 companies")
        names = {}
        for row in companies:
            if row[0] in pins:
                require(row[0] not in names, "Duplicate EIA-176 company " + row[0])
                names[row[0]] = ",".join(row[2:]).strip()
        data = read("all_data_176.csv")
        require(next(data)[:7] == ["YEAR", "ID", "ATYPE", "RKEY", "AREA1", "LINE", "VALUE"],
                "EIA-176 sales columns")
        totals = {key: {} for key in pins}
        for row in data:
            if row[0] != str(YEAR) or row[1] not in pins or row[5] != "1010":
                continue
            _, key, kind, rkey, state, _, value = row[:7]
            require(state == pins[key]["state"] == key[-2:] and rkey.strip() == "001"
                    and kind not in totals[key], "Unexpected or duplicate gas record " + key)
            totals[key][kind] = Decimal(value)
        for key, pin in pins.items():
            expected = {"CS": pin["revenue"], "VL": pin["sales"], "CT": pin["customers"]}
            require(names.get(key) == pin["reporter"] and totals[key] == expected,
                    "EIA-176 reporter or residential sales changed for " + key)


def sheet_rows(book):
    """Read just the observed residential columns of the EIA-861 States sheet."""
    with zipfile.ZipFile(io.BytesIO(book)) as z:
        workbook = ET.fromstring(member(z, "xl/workbook.xml", 1))
        sheet = workbook.find(".//{*}sheet")
        rid = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        require(sheet.get("name") == "States" and sheet.get(rid) == "rId1", "Missing States sheet")
        links = ET.fromstring(member(z, "xl/_rels/workbook.xml.rels", 1))
        require([r.get("Target") for r in links if r.get("Id") == "rId1"] ==
                ["worksheets/sheet1.xml"], "Unexpected EIA workbook relationship")
        strings = ET.fromstring(member(z, "xl/sharedStrings.xml", 4))
        table = ["".join(s.itertext()).strip() for s in strings]
        xml = member(z, "xl/worksheets/sheet1.xml", 24)
        for _, row in ET.iterparse(io.BytesIO(xml)):
            if not row.tag.endswith("}row"):
                continue
            cells = {}
            for cell in row.findall("{*}c"):
                col = cell.get("r").rstrip("0123456789")
                if col not in tuple("ABCDEFGHIJKL"):
                    continue
                require(col not in cells and cell.find("{*}f") is None, "Invalid EIA-861 cell " + col)
                value = cell.findtext("{*}v")
                if cell.get("t") == "s":
                    require(value.isdigit(), "Invalid EIA-861 string index")
                    value = table[int(value)]
                cells[col] = value
            yield [cells.get(c) for c in "ABCDEFGHIJKL"]
            row.clear()


def power_sales(archive, pins):
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        rows = sheet_rows(member(z, "Sales_Ult_Cust_2025.xlsx", 8))
        require(next(rows)[9] == "RESIDENTIAL" and next(rows)[9:] == ["Revenues", "Sales", "Customers"],
                "EIA-861 residential columns changed")
        require(next(rows) == ["Data Year", "Utility Number", "Utility Name", "Part", "Service Type",
                               "Data Type\nO = Observed\nI = Imputed", "State", "Ownership", "BA Code",
                               "Thousand Dollars", "Megawatthours", "Count"], "EIA-861 header changed")
        totals = {key: [0, 0, 0] for key in pins}
        seen = set()
        for year, uid, company, part, service, obs, st, _, ba, usd, mwh, customers in rows:
            key = (st, uid)
            if key not in pins or service != "Bundled" or obs != "O":
                continue
            pin = pins[key]
            # Versant reports two balancing authorities for its Maine operations.
            row_key = (key, part, ba)
            require(year == str(YEAR) and row_key not in seen and company == pin["reporter"],
                    "Unexpected EIA-861 reporter or duplicate " + str(key))
            seen.add(row_key)
            fields = [Decimal(usd) * 1000, Decimal(mwh), Decimal(customers)]
            for i, value in enumerate(fields):
                require(value.is_finite() and value > 0, "Invalid EIA-861 field " + str(key))
                totals[key][i] += value
        for key, pin in pins.items():
            expected = [pin["revenue"], pin["sales"], pin["customers"]]
            # XLSX numeric serialization can add fractions of a microdollar.
            # The published precision is whole dollars. Reject cent changes.
            dollars = totals[key][0]
            require(abs(dollars - round(dollars)) < Decimal("0.00001"), "Unexpected EIA precision")
            totals[key][0] = round(dollars)
            require(totals[key] == expected, "Missing or revised EIA-861 sales for " + str(key))


def check_provider(p, pin, service):
    name = pin["name"]
    power = service == "electricity"
    meta = {k: v for k, v in pin.items() if k not in ("name", "region", "reporter", "customers")}
    require(p["eia"] == meta and pin["year"] == YEAR and pin["service"] == ("Bundled" if power else "1010")
            and p["supplies"] == [service] and p["regions"] == [pin["region"]]
            and p["source"] == (POWER if power else GAS), "Unapproved EIA mapping for " + name)
    require(len(p["plans"]) == 1 and not {"nextRates", "meterRates", "detailedRates", "startsAt"} & p.keys(),
            "Unexpected alternative rates for " + name)
    plan = p["plans"][0]
    require(set(plan) == {"name", "features", "unitRate", "unit", "dailyCharge", "monthlyFee"}
            and plan["dailyCharge"] == plan["monthlyFee"] == 0
            and plan["unit"] == ("kWh" if power else "therms")
            and plan["name"] == "2025 average · estimate", "Unexpected EIA plan for " + name)
    label = "2025 bundled residential sales, EIA-861" if power else "2025 household gas sales, EIA-176 line 10.1"
    expected = f"{label} · {pin['reporter']} ({pin['id']})."
    require(plan["features"][0].casefold() == expected.casefold(), "Incorrect historical attribution for " + name)
    per_unit = Decimal(pin["revenue"]) / pin["sales"]
    if power:
        rate = round(per_unit / 1000, 7)  # dollars per MWh to dollars per kWh
    else:
        factor = pin["thermsPerMcf"]
        require(f"{factor:.2f} therms per thousand cubic feet" in plan["features"][2],
                "Incorrect gas units for " + name)
        rate = round(per_unit / Decimal(str(factor)), 8)
    require(type(plan["unitRate"]) is float and Decimal(str(plan["unitRate"])) == rate,
            "Incorrect price calculation for " + name)


def verify(feed, fetch=download):
    pins = json.loads(BASELINE.read_text(encoding="utf-8"))
    us = feed["providers"]["US"]
    approved = []
    for service in ("electricity", "gas"):
        rows = [p for p in us[service] if "eia" in p]
        lookup = {p["name"]: p for p in rows}
        require(len(pins[service]) == len(lookup) == len(rows) == 86
                and set(lookup) == {p["name"] for p in pins[service]}, "Incomplete EIA list for " + service)
        for pin in pins[service]:
            check_provider(lookup[pin["name"]], pin, service)
            approved.append(dict(service=service, name=pin["name"], id=pin["id"], state=pin["state"]))
    power = {(x["state"], str(x["id"])): x for x in pins["electricity"]}
    gas = {x["id"]: x for x in pins["gas"]}
    require(len(power) == len(gas) == 86, "Duplicate baseline IDs")
    with ThreadPoolExecutor(max_workers=3) as pool:
        electric_zip, gas_zip, heat = pool.map(fetch, URLS)
    factors = heat_content(heat)
    for pin in gas.values():
        require(factors[pin["state"]] == (pin["region"], pin["thermsPerMcf"]),
                "EIA state gas heat content changed for " + pin["state"])
    power_sales(electric_zip, power)
    gas_sales(gas_zip, gas)
    return {"year": YEAR, "providers": approved}


if __name__ == "__main__":
    try:
        if len(sys.argv) == 3 and sys.argv[1] == "--references":
            # Fixed EIA endpoints, fetched serially. Leave all tariff parsing
            # and matching to the same validator used in the offline tests.
            urls = TABLES[sys.argv[2]]
            tables = [download(url).decode("latin1") for url in urls]
            print(json.dumps({"urls": urls, "tables": tables}))
        else:
            data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
            print(json.dumps(verify(data), separators=(",", ":")))
    except Exception as exc:
        sys.exit(f"EIA verification withheld: {type(exc).__name__}: {exc}")
