"""Offline tests. Generate tiny EIA-format archives in memory, with no network calls."""
import copy
import io
import json
import sys
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

sys.dont_write_bytecode = True
import eia


def archive(files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        for name, contents in files.items():
            z.writestr(name, contents)
    return data.getvalue()


def workbook(rows):
    values = [
        [""]*9 + ["RESIDENTIAL"],
        [""]*9 + ["Revenues", "Sales", "Customers"],
        ["Data Year", "Utility Number", "Utility Name", "Part", "Service Type",
         "Data Type\nO = Observed\nI = Imputed", "State", "Ownership", "BA Code",
         "Thousand Dollars", "Megawatthours", "Count"],
    ]
    for p in rows:
        values.append([2025, p["id"], p["reporter"], "A", "Bundled", "O", p["state"], "Municipal",
                       "BA", p["revenue"]/1000, p["sales"], p["customers"]])
    strings = []
    xml = []
    for n, row in enumerate(values, start=1):
        xml.append("<row>")
        for col, x in zip("ABCDEFGHIJKL", row):
            if isinstance(x, str):
                strings.append("<si><t>"+escape(x)+"</t></si>")
                xml.append(f'<c r="{col}{n}" t="s"><v>{len(strings)-1}</v></c>')
            else:
                xml.append(f'<c r="{col}{n}"><v>{x}</v></c>')
        xml.append("</row>")
    xlsx = archive({
        "xl/workbook.xml": '<sheets xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/'
                           'relationships"><sheet name="States" r:id="rId1"/></sheets>',
        "xl/_rels/workbook.xml.rels": '<R><rel Id="rId1" Target="worksheets/sheet1.xml"/></R>',
        "xl/sharedStrings.xml": "<sst>"+"".join(strings)+"</sst>",
        "xl/worksheets/sheet1.xml": '<sheet xmlns="urn:test">'+"".join(xml)+"</sheet>",
    })
    return archive({"Sales_Ult_Cust_2025.xlsx": xlsx})


def gas_zip(rows):
    names = ["COMPANY_ID,ACTIVITY_STATUS,NAME1"]
    sales = ["YEAR,ID,ATYPE,RKEY,AREA1,LINE,VALUE,REF_CODE,REF_NAME"]
    for p in rows:
        names.append(f"{p['id']},F,{p['reporter']}")
        for code, field in [("VL", "sales"), ("CS", "revenue"), ("CT", "customers")]:
            sales.append(f"2025,{p['id']},{code},001  ,{p['state']},1010,{p[field]},,")
    return archive({"all_company_176.csv": "\n".join(names).encode("latin1"),
                    "all_data_176.csv": "\n".join(sales)})


def heat(rows):
    # A newer survey column must not be mistaken for the approved year.
    states = {p["state"]: p for p in reversed(rows)}
    page = '(Btu per Cubic Foot)<th class="Series5">2025</th><th class="Series5">2026</th>'
    for st, p in states.items():
        btu = round(p["thermsPerMcf"]*100)
        page += (f'<tr class="DataRow"><td class="DataStub1">{p["region"]}</td>'
                 f'<td class="DataB">{btu:,}</td><td class="Current2">999</td>'
                 f'<a href="nga_epg0_vgth_s{st.lower()}_btucfa.htm">Link</a></tr>')
    return page.encode()


class CheckEIA(unittest.TestCase):
    def setUp(self):
        self.pins = json.loads(eia.BASELINE.read_text(encoding="utf-8"))
        self.feed = json.loads((Path(__file__).resolve().parents[1] /
                                "fair-data-v2.json").read_text(encoding="utf-8"))

    def verify(self, broken_index=None):
        gas = self.pins["gas"]
        files = dict(zip(eia.URLS, (workbook(self.pins["electricity"]), gas_zip(gas), heat(gas))))
        if broken_index is not None:
            key = eia.URLS[broken_index]
            files[key] = files[key][:100]
        return eia.verify(self.feed, files.__getitem__)

    def test_complete_historical_data(self):
        original = copy.deepcopy(self.feed)
        result = self.verify()
        self.assertEqual(2025, result["year"])
        self.assertEqual(172, len(result["providers"]))
        self.assertEqual(original, self.feed)

    def test_partial_network_response(self):
        for idx in range(3):
            with self.subTest(idx=idx), self.assertRaises((ValueError, zipfile.BadZipFile)):
                self.verify(idx)

    def test_revised_eia_data(self):
        for service, field in (("electricity", "sales"), ("electricity", "revenue"),
                               ("gas", "customers"), ("gas", "thermsPerMcf"),
                               ("gas", "reporter"), ("gas", "sales"), ("gas", "revenue")):
            row = self.pins[service][0]
            value = row[field]
            row[field] = "Changed name" if field == "reporter" else value+1
            with self.subTest(field=field, service=service), self.assertRaises(ValueError):
                self.verify()
            row[field] = value

    def test_incomplete_or_duplicate_survey(self):
        for service in self.pins:
            rows = self.pins[service]
            for new in (rows[1:], rows + rows[:1]):
                self.pins[service] = new
                with self.subTest(service=service, length=len(new)), self.assertRaises(ValueError):
                    self.verify()
            self.pins[service] = rows

    def test_changed_feed(self):
        p = next(p for p in self.feed["providers"]["US"]["gas"] if "eia" in p)
        for obj, key, replacement in [(p["eia"], "year", 2026), (p["eia"], "id", "17699999NY"),
                                      (p["plans"][0], "unitRate", 0.01),
                                      (p["plans"][0], "monthlyFee", 20)]:
            original = obj[key]
            obj[key] = replacement
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.verify()
            obj[key] = original


if __name__ == "__main__":
    unittest.main()
