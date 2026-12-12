"""Builds public/templates/psglobalhub-import-template.xlsx (run again after changing columns)."""
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter
import sys

OUT = sys.argv[1]
F = "Arial"
RED = PatternFill("solid", fgColor="B91C1C")
GREY = PatternFill("solid", fgColor="475569")
INPUT = PatternFill("solid", fgColor="FFFBEB")
EX = PatternFill("solid", fgColor="F1F5F9")
thin = Side(style="thin", color="CBD5E1")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
ROWS = 1000  # rows prepared for entry

ID_TYPES = ["Aadhaar card", "Voter ID", "Passport", "Driving licence", "PAN card", "Other government ID"]
SERVICES = ["Home Nursing", "Elderly Care", "Home Maid / Housekeeping", "Baby Care", "Delivery Care", "Hospital Bystander",
            "Nursing Assistance (institution)", "Physiotherapy", "Accident Support"]
GENDERS = ["Female", "Male", "Other"]
EMPLOYMENT = ["Permanent", "Temporary", "Trainee", "Part time"]

# (header, width, required, kind, example, help)
STAFF = [
    ("Name *", 26, True, "text", "EXAMPLE — Anitha Joseph", "Full name of the nurse / staff member."),
    ("Mobile number *", 16, True, "phone", "9000000001", "10-digit mobile number. Used to match existing staff: the same number updates that person instead of adding a new one."),
    ("ID proof type *", 20, True, "idtype", "Aadhaar card", "Choose from the list."),
    ("ID number – last 4 digits *", 16, True, "last4", "4821", "ONLY the last 4 digits. Do not type the full Aadhaar number (if you paste it, only the last 4 digits are kept). Upload the card scan on the staff record after importing."),
    ("Gender", 10, False, "gender", "Female", ""),
    ("Date of birth", 14, False, "date", "15/06/1990", "DD/MM/YYYY"),
    ("Designation", 18, False, "text", "Home Nurse", "Default: Home Nurse"),
    ("Service type", 22, False, "service", "Home Nursing", "Main service this person does."),
    ("Employment", 14, False, "employment", "Temporary", "Default: Temporary"),
    ("Pay per day (₹)", 13, False, "money", 800, "Default daily pay, in rupees."),
    ("Experience (years)", 12, False, "int", 5, ""),
    ("Languages", 20, False, "text", "Malayalam, Tamil", ""),
    ("Skills", 28, False, "text", "Ryles tube, bed-sore care", ""),
    ("Address", 30, False, "text", "House name, street, PIN", ""),
    ("Area / taluk", 16, False, "text", "Kozhikode", ""),
    ("District", 14, False, "text", "Kozhikode", ""),
    ("State", 12, False, "text", "Kerala", ""),
    ("Joined on", 13, False, "date", "01/04/2025", "DD/MM/YYYY"),
    ("Bank / UPI", 22, False, "text", "name@okbank", "For salary payments."),
    ("Notes", 28, False, "text", "", ""),
]
CLIENTS = [
    ("Name (family / payer) *", 26, True, "text", "EXAMPLE — Rajan Menon", "The person who pays (son, daughter, family member). The patient goes in the Patient name column."),
    ("Mobile number *", 16, True, "phone", "9000000002", "10-digit mobile number. The same number updates an existing client instead of adding a new one."),
    ("ID proof type *", 20, True, "idtype", "Aadhaar card", "Choose from the list."),
    ("ID number – last 4 digits *", 16, True, "last4", "7302", "ONLY the last 4 digits. Do not type the full Aadhaar number (if you paste it, only the last 4 digits are kept). Upload the card scan on the client record after importing."),
    ("Alternate mobile", 16, False, "phone", "", ""),
    ("Email", 24, False, "text", "", ""),
    ("Patient name", 22, False, "text", "Kamala Menon", ""),
    ("Patient age", 10, False, "int", 78, ""),
    ("Patient gender", 12, False, "gender", "Female", ""),
    ("Condition / care needs", 30, False, "text", "Bedridden, Ryles tube feeding", ""),
    ("Service type", 22, False, "service", "Home Nursing", ""),
    ("Address", 30, False, "text", "House name, street, PIN", ""),
    ("Area / location", 18, False, "text", "Nadakkavu, Kozhikode", ""),
    ("Latitude", 11, False, "coord", 11.2671, "Optional. From Google Maps (right-click the house → copy the numbers). Used for the check-in geofence and nurse matching."),
    ("Longitude", 11, False, "coord", 75.7739, ""),
    ("Notes", 28, False, "text", "", ""),
]

wb = Workbook()

# ---------- Read me ----------
rd = wb.active
rd.title = "Read me"
rd.sheet_view.showGridLines = False
rd.column_dimensions["A"].width = 3
rd.column_dimensions["B"].width = 110
lines = [
    ("PSGlobalHub — import active staff and clients", Font(name=F, size=16, bold=True, color="0F766E")),
    ("", None),
    ("How to use", Font(name=F, size=12, bold=True)),
    ("1. Fill the 'Staff' sheet with active nurses / staff, and the 'Clients' sheet with active clients. You can fill one sheet or both.", None),
    ("2. Start on row 3. Row 2 is a grey EXAMPLE row showing the format — leave it or delete it; rows whose name starts with EXAMPLE are never imported.", None),
    ("3. In PSGlobalHub open the right business (Tata Home Nursing or DearCare Services), go to Organisation → Data import, choose the branch, upload this file and press Preview. If the preview is clean, upload again and press Import.", None),
    ("4. After importing, open each person and upload the scan of their ID card (front and back).", None),
    ("", None),
    ("Required columns (red headings)", Font(name=F, size=12, bold=True, color="B91C1C")),
    ("Name, Mobile number, ID proof type and ID number – last 4 digits. A row missing any of these is NOT imported; the preview lists it with its row number.", None),
    ("", None),
    ("Proof of identity — why only the last 4 digits", Font(name=F, size=12, bold=True)),
    ("Aadhaar rules restrict storing full Aadhaar numbers, so PSGlobalHub keeps only the document type and its last 4 digits (like a masked Aadhaar: XXXX XXXX 4821). If a full number is pasted, only its last 4 digits are kept. The card itself is kept as a private scan on the person's record.", None),
    ("", None),
    ("Good to know", Font(name=F, size=12, bold=True)),
    ("• The mobile number identifies a person: if a staff member or client with the same number already exists in that business, their record is updated (empty cells never erase existing details).", None),
    ("• Imported staff are marked Available (active) and Verification: pending until their ID scan is checked. Imported clients are marked Active.", None),
    ("• Dates: DD/MM/YYYY. Money: numbers only (800, not ₹800). Mobile numbers: 10 digits, no +91 needed.", None),
    ("• Use the drop-down lists where a cell offers one (ID proof type, gender, service type, employment).", None),
    ("• Do not rename the sheets or the column headings.", None),
]
for i, (text, font) in enumerate(lines, start=2):
    c = rd.cell(row=i, column=2, value=text)
    c.font = font or Font(name=F, size=11, color="334155")
    c.alignment = Alignment(wrap_text=True, vertical="top")
    if font is None and text:
        rd.row_dimensions[i].height = 15 * -(-len(text) // 95) + 3  # one line per ~95 characters at width 110

# ---------- Lists (hidden) ----------
ls = wb.create_sheet("Lists")
for col, (head, values) in enumerate([("ID proof type", ID_TYPES), ("Service type", SERVICES), ("Gender", GENDERS), ("Employment", EMPLOYMENT)], start=1):
    ls.cell(row=1, column=col, value=head).font = Font(name=F, bold=True)
    for r, v in enumerate(values, start=2):
        ls.cell(row=r, column=col, value=v).font = Font(name=F)
ls.sheet_state = "hidden"
ref = {"idtype": f"Lists!$A$2:$A${1+len(ID_TYPES)}", "service": f"Lists!$B$2:$B${1+len(SERVICES)}",
       "gender": f"Lists!$C$2:$C${1+len(GENDERS)}", "employment": f"Lists!$D$2:$D${1+len(EMPLOYMENT)}"}


def build(name, cols, color):
    ws = wb.create_sheet(name)
    ws.freeze_panes = "B2"
    ws.sheet_properties.tabColor = color
    last_row = ROWS + 2
    for ci, (head, width, req, kind, example, help_) in enumerate(cols, start=1):
        L = get_column_letter(ci)
        ws.column_dimensions[L].width = width
        h = ws.cell(row=1, column=ci, value=head)
        h.font = Font(name=F, bold=True, color="FFFFFF")
        h.fill = RED if req else GREY
        h.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        h.border = BORDER
        if help_:
            h.comment = Comment(help_, "PSGlobalHub", width=300, height=110)
        e = ws.cell(row=2, column=ci, value=example if example != "" else None)
        e.font = Font(name=F, italic=True, color="64748B")
        e.fill = EX
        e.border = BORDER
        rng = f"{L}3:{L}{last_row}"
        # number formats for entry rows (text for phone / digits so leading zeros survive)
        fmt = {"phone": "@", "last4": "@", "date": "DD/MM/YYYY", "money": "#,##0", "int": "0", "coord": "0.000000"}.get(kind, "General")
        for r in range(2, last_row + 1):
            c = ws.cell(row=r, column=ci)
            c.number_format = fmt if kind not in ("phone", "last4") else "@"
            if r >= 3:
                c.font = Font(name=F)
                if req:
                    c.fill = INPUT
        if kind == "phone":
            v = DataValidation(type="custom", formula1=f'AND(LEN({L}3)=10,ISNUMBER(--{L}3))', allow_blank=not req,
                               errorTitle="Mobile number", error="Enter a 10-digit mobile number (no +91, no spaces).", showErrorMessage=True)
        elif kind == "last4":
            v = DataValidation(type="custom", formula1=f'AND(LEN({L}3)>=4,ISNUMBER(--SUBSTITUTE({L}3," ","")))', allow_blank=False,
                               errorTitle="Last 4 digits", error="Enter the last 4 digits of the ID number (only numbers).", showErrorMessage=True,
                               promptTitle="Last 4 digits only", prompt="Do not type the full Aadhaar number.", showInputMessage=True)
        elif kind in ref:
            v = DataValidation(type="list", formula1=f"={ref[kind]}", allow_blank=not req, showErrorMessage=True,
                               errorTitle=head.replace(" *", ""), error="Choose a value from the list.")
        elif kind == "date":
            v = DataValidation(type="date", operator="between", formula1="DATE(1930,1,1)", formula2="DATE(2100,12,31)", allow_blank=True,
                               showErrorMessage=True, errorTitle="Date", error="Enter a date as DD/MM/YYYY.")
        elif kind in ("money", "int"):
            v = DataValidation(type="decimal", operator="between", formula1="0", formula2="100000", allow_blank=True,
                               showErrorMessage=True, errorTitle=head, error="Numbers only.")
        else:
            v = None
        if v is not None:
            v.add(rng)
            ws.add_data_validation(v)
    ws.row_dimensions[1].height = 34
    # a note at the end of the header row naming what to edit
    note = ws.cell(row=1, column=len(cols) + 2, value="Red headings = required · fill from row 3 · grey row 2 is an example (never imported)")
    note.font = Font(name=F, italic=True, color="B91C1C")
    ws.column_dimensions[get_column_letter(len(cols) + 2)].width = 70
    return ws


build("Staff", STAFF, "0F766E")
build("Clients", CLIENTS, "2563EB")
wb.move_sheet("Lists", offset=10)
wb.active = 1  # open on the Staff sheet
for ws in wb.worksheets:
    ws.sheet_view.tabSelected = ws.title == "Staff"
wb.save(OUT)
print("saved", OUT)
