// ============================================================================
// SupaApp — api/app.js (Vercel Serverless Function)
// Core Enterprise Backend Engine powered by Supabase PostgreSQL
// Roles: Biller -> HOD -> Account -> Finance -> CFO -> SuperAdmin
// Features: Department Isolation for HOD, Bypass Controls, 100% Parameterized
// ============================================================================

const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

// ─────────────────────────────────────────────
// 1. Supabase Singleton Client Initialization
// ─────────────────────────────────────────────
let supabaseInstance = null;

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in environment variables.");
  }

  if (!supabaseInstance) {
    supabaseInstance = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return supabaseInstance;
}

// ─────────────────────────────────────────────
// 2. Helpers: Password Hashing, Tokens & Response
// ─────────────────────────────────────────────
function hashPassword(password) {
  if (!password) return "";
  return crypto.createHash("sha256").update(password.toString()).digest("hex");
}

function generateToken(user) {
  const payload = `${user.email}:${user.role}:${Date.now()}:${crypto.randomBytes(16).toString("hex")}`;
  return crypto.createHash("sha256").update(payload).digest("hex");
}

const Response = {
  success(res, data = {}, message = "OK") {
    return res.status(200).json({ success: true, message, data });
  },
  error(res, message = "Error", code = 400) {
    return res.status(code).json({ success: false, message, code });
  }
};

// Map incoming UI fields (e.g. "A1. Billed To", "A20. Basic Amount") to PostgreSQL snake_case columns
function mapFieldsToDbPayload(fields = {}) {
  const payload = {};
  if (!fields || typeof fields !== "object") return payload;

  const keyMap = {
    // Section A
    "a1. billed to": "a1_billed_to",
    "a2. our name correct": "a2_our_name_correct",
    "a3. address present": "a3_address_present",
    "a4. our address": "a4_our_address",
    "a5. address correct": "a5_address_correct",
    "a6. pan present": "a6_pan_present",
    "a7. our pan": "a7_our_pan",
    "a8. pan correct": "a8_pan_correct",
    "a9. gst present": "a9_gst_present",
    "a10. our gst": "a10_our_gst",
    "a10. our gst no": "a10_our_gst",
    "a11. gst correct": "a11_gst_correct",
    "a12. invoice date": "a12_invoice_date",
    "a13. invoice number": "a13_invoice_number",
    "a14. vendor name": "a14_vendor_name",
    "a15. vendor address": "a15_vendor_address",
    "a16. bill description": "a16_bill_description",
    "a17. notes": "a17_notes",
    "a18. rev/capital": "a18_rev_capital",
    "a18. rev / capital": "a18_rev_capital",
    "a19. ledger name": "a19_ledger_name",
    "a20. basic amount": "a20_basic_amount",
    "a21. invoice type": "a21_invoice_type",
    "a22. final invoice by": "a22_final_invoice_by",
    "a23. first time vendor": "a23_first_time_vendor",
    "a24. amount justified": "a24_amount_justified",

    // Section B
    "b1. tds applicable": "b1_tds_applicable",
    "b2. vendor pan avail": "b2_vendor_pan_avail",
    "b3. vendor pan": "b3_vendor_pan",
    "b4. pan inoperative": "b4_pan_inoperative",
    "b5. vendor entity type": "b5_vendor_entity_type",
    "b5. entity type": "b5_vendor_entity_type",
    "b6. tds section": "b6_tds_section",
    "b7. tds rate": "b7_tds_rate",
    "b8. tds amount": "b8_tds_amount",

    // Section C
    "c1. gst charged": "c1_gst_charged",
    "c2. vendor gst avail": "c2_vendor_gst_avail",
    "c3. vendor gst no": "c3_vendor_gst_no",
    "c4. taxpayer type": "c4_taxpayer_type",
    "c5. comp gst wrong": "c5_comp_gst_wrong",
    "c6. gst returns filed": "c6_gst_returns_filed",
    "c7. our gst correct": "c7_our_gst_correct",
    "c8. place of supply": "c8_place_of_supply",
    "c9. correct gst type": "c9_correct_gst_type",
    "c10. prior gst pending": "c10_prior_gst_pending",
    "c11. blocked credit": "c11_blocked_credit",

    // Section D
    "d1. final payable amt": "d1_final_payable_amt",
    "d1. final payable": "d1_final_payable_amt",
    "d2. invoice by": "d2_invoice_by",
    "d3. received via": "d3_received_via",
    "d4. hod name": "d4_hod_name",
    "d5. hod approval": "d5_hod_approval",
    "d6. hod screenshot": "d6_hod_screenshot",
    "d7. arvind/alok apprvl": "d7_arvind_alok_apprvl",
    "d8. arvind/alok ss": "d8_arvind_alok_ss",
    "d9. update person": "d9_update_person",
    "d10. update email": "d10_update_email",
    "d11. narration": "d11_narration"
  };

  const numericCols = ["a20_basic_amount", "b8_tds_amount", "d1_final_payable_amt"];

  Object.keys(fields).forEach(rawKey => {
    let val = fields[rawKey];
    const cleanLower = rawKey.trim().toLowerCase();
    
    // Resolve column name
    let col = keyMap[cleanLower];
    if (!col) {
      if (/^[a-d]\d+_[a-z0-9_]+$/.test(cleanLower)) {
        col = cleanLower;
      } else {
        const m = cleanLower.match(/^([a-d]\d+)\.\s*(.*)$/);
        if (m) {
          col = `${m[1]}_${m[2].replace(/[\s\/-]+/g, "_").replace(/[^a-z0-9_]/g, "")}`;
        } else {
          col = cleanLower.replace(/[\s\.-]+/g, "_");
        }
      }
    }

    // Number conversion for numeric columns
    if (numericCols.includes(col)) {
      if (val === "" || val === null || val === undefined) {
        val = 0;
      } else {
        val = Number(String(val).replace(/[^0-9.-]/g, "")) || 0;
      }
    } else if (val === null || val === undefined) {
      val = "";
    }

    payload[col] = val;
  });

  return payload;
}

// Clean any legacy concatenated approval flow strings from narration
function getCleanNarration(rawNarr) {
  if (!rawNarr) return "";
  const parts = String(rawNarr).split(/\s*\|\s*(?:Biller|HOD|Account|Finance|CFO|SuperAdmin|Super Admin)\s+(?:Approved|Bypassed|Rejected):/i);
  return (parts[0] || "").trim();
}

// Scan both master_invoices and invoices to generate a 100% unique, non-colliding ID
async function generateNextInvoiceUniqueId(supabase) {
  const currentYear = new Date().getFullYear();
  const prefix = `INV-${currentYear}-`;

  try {
    const [{ data: masterRows }, { data: intakeRows }] = await Promise.all([
      supabase
        .from("master_invoices")
        .select("invoice_unique_id")
        .ilike("invoice_unique_id", `${prefix}%`)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("invoices")
        .select("invoice_unique_id")
        .ilike("invoice_unique_id", `${prefix}%`)
        .order("created_at", { ascending: false })
        .limit(100)
    ]);

    let maxNum = 1000;
    const all = [...(masterRows || []), ...(intakeRows || [])];
    all.forEach(r => {
      if (r && r.invoice_unique_id) {
        const m = String(r.invoice_unique_id).match(/INV-\d{4}-(\d+)/i);
        if (m) {
          const num = parseInt(m[1], 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        }
      }
    });

    let nextNum = maxNum + 1;
    let candidate = `${prefix}${nextNum}`;

    let collision = true;
    while (collision) {
      candidate = `${prefix}${nextNum}`;
      const [{ data: inM }, { data: inI }] = await Promise.all([
        supabase.from("master_invoices").select("id").eq("invoice_unique_id", candidate).maybeSingle(),
        supabase.from("invoices").select("id").eq("invoice_unique_id", candidate).maybeSingle()
      ]);
      if (!inM && !inI) {
        collision = false;
      } else {
        nextNum++;
      }
    }
    return candidate;
  } catch (err) {
    console.error("[generateNextInvoiceUniqueId Error]", err);
    return `${prefix}${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 90)}`;
  }
}

// Convert a database row from Supabase into complete UI compatible object (all 54 points + snake_case)
function formatInvoiceForUI(b, isNew = false, approvals = []) {
  if (!b) return {};
  let statusLabel = isNew ? "New" : `Sent to ${b.current_stage || "Pending"}`;
  if (!isNew && b.current_stage === "Completed") {
    statusLabel = (b.overall_status === "FAIL" || b.overall_status === "Rejected") ? "Rejected" : "Approved";
  }

  const approvalHistory = (approvals && approvals.length > 0) ? approvals : (b.approval_history || []);
  const getLatestAction = (stageName) => {
    const matches = approvalHistory.filter(a => (a.stage || "").toLowerCase() === stageName.toLowerCase());
    return matches.length > 0 ? matches[matches.length - 1] : null;
  };

  const billerAction = getLatestAction("Biller");
  const hodAction = getLatestAction("HOD");
  const accountAction = getLatestAction("Account");
  const financeAction = getLatestAction("Finance");
  const cfoAction = getLatestAction("CFO");
  const saAction = getLatestAction("SuperAdmin");

  const rejectActions = approvalHistory.filter(a => (a.action_type || "").toLowerCase().includes("reject"));
  const rejectAction = rejectActions.length > 0 ? rejectActions[rejectActions.length - 1] : null;

  let narrationRejectionBy = "";
  let narrationRejectionReason = "";
  if (b.d11_narration && /rejected:/i.test(b.d11_narration)) {
    const matches = [...b.d11_narration.matchAll(/(Biller|HOD|Account|Finance|CFO|SuperAdmin|Super Admin)\s+Rejected:\s*([^|]+)/gi)];
    if (matches.length > 0) {
      const lastM = matches[matches.length - 1];
      narrationRejectionBy = lastM[1].trim();
      narrationRejectionReason = lastM[2].trim();
    }
  }

  const order = ["Received", "Biller", "HOD", "Account", "Finance", "CFO", "SuperAdmin", "Completed"];
  const currentStage = (b.current_stage || (isNew ? "New" : "Biller")).trim();
  const cIdx = order.indexOf(currentStage);
  // An invoice is only failed/rejected overall if it has completed/terminated as FAIL/Rejected.
  // If current_stage is sitting in an active review stage (e.g. Biller, HOD, Account), it is actively in progress!
  const isFailed = (currentStage === "Completed" || currentStage === "Rejected") &&
    (b.overall_status === "FAIL" || b.overall_status === "Rejected");

  const resolvedRejectionBy = rejectAction?.approver_role || rejectAction?.stage || narrationRejectionBy || b.rejection_by || b["Rejection By"] || "";
  const resolvedRejectionReason = rejectAction?.remark || narrationRejectionReason || b.rejection_reason || b["Rejection Reason"] || (isFailed ? "Rejected during review" : "");

  const billReceivedIso = b.timestamp || b.created_at || new Date().toISOString();
  const tReceived = new Date(billReceivedIso).getTime();

  let safeBillerSendAt = billerAction?.action_taken_at || (isNew ? "" : billReceivedIso);
  if (safeBillerSendAt && tReceived && new Date(safeBillerSendAt).getTime() < tReceived - 60000) {
    safeBillerSendAt = (cIdx > 1) ? billReceivedIso : (isNew ? "" : billReceivedIso);
  }

  const getStageStatus = (stageName, actionObj) => {
    const sIdx = order.indexOf(stageName);
    // If the bill is currently sitting at an earlier stage in the pipeline and is not rejected overall,
    // downstream stages have not been reached in this cycle and cannot be Rejected or Approved!
    if (!isFailed && currentStage !== "Completed" && cIdx !== -1 && sIdx > cIdx) {
      return "";
    }
    if (actionObj) {
      if (actionObj.action_type.includes("Reject")) return "Rejected";
      if (actionObj.action_type.includes("Bypass")) return "Bypassed";
      return "Approved";
    }
    if (currentStage === "Completed" || (cIdx !== -1 && cIdx > sIdx)) return "Bypassed";
    if (currentStage === stageName) return "Pending";
    return "";
  };

  const safeActionDate = (stageName, actionObj) => {
    const sIdx = order.indexOf(stageName);
    if (!isFailed && currentStage !== "Completed" && cIdx !== -1 && sIdx > cIdx) {
      return "";
    }
    return actionObj?.action_taken_at || "";
  };

  const safeActionRemark = (stageName, actionObj) => {
    const sIdx = order.indexOf(stageName);
    if (!isFailed && currentStage !== "Completed" && cIdx !== -1 && sIdx > cIdx) {
      return "";
    }
    return actionObj?.remark || "";
  };

  return {
    ...b,
    queueRowIndex: b.id,
    rowIndex: b.id,
    _sheetRowIndex: b.id,
    _sourceSheet: isNew ? "Invoices" : "Master_Invoices",
    "Approval Status": statusLabel,
    overall_status: isFailed ? (b.overall_status || "FAIL") : (b.current_stage === "Completed" ? (b.overall_status || "Approved") : "REVIEW"),
    isNew: isNew,
    "Drive URL": b.drive_url || "",
    "Attachment Name": b.attachment_name || "",
    "🚩 Red Flags": b.red_flags || "",
    Timestamp: billReceivedIso,

    "Rejection By": resolvedRejectionBy,
    "rejection_by": resolvedRejectionBy,
    "Rejection Reason": resolvedRejectionReason,
    "rejection_reason": resolvedRejectionReason,

    // Field aliases for backward compatibility & direct property access
    invoice_number: b.a13_invoice_number || b.invoice_unique_id || "",
    invoice_date: b.a12_invoice_date || "",
    vendor_name: b.a14_vendor_name || "",
    description: b.a16_bill_description || "",
    total_amount: Number(b.d1_final_payable_amt || b.a20_basic_amount) || 0,

    "Biller_Send_At": safeBillerSendAt,
    "HOD_Send_At": safeActionDate("HOD", hodAction),
    "HOD_Status": getStageStatus("HOD", hodAction),
    "HOD_Remark": safeActionRemark("HOD", hodAction),
    "Account_Send_At": safeActionDate("Account", accountAction),
    "Account_Status": getStageStatus("Account", accountAction),
    "Account_Remark": safeActionRemark("Account", accountAction),
    "Finance_Send_At": safeActionDate("Finance", financeAction),
    "Finance_Status": getStageStatus("Finance", financeAction),
    "Finance_Remark": safeActionRemark("Finance", financeAction),
    "CFO_Send_At": safeActionDate("CFO", cfoAction),
    "CFO_Status": getStageStatus("CFO", cfoAction),
    "CFO_Remark": safeActionRemark("CFO", cfoAction),
    "SA_Approved_At": safeActionDate("SuperAdmin", saAction) || (!isFailed && b.current_stage === "Completed" ? (b.close_at || "") : ""),
    "SA_Status": (() => {
      if (!isFailed && currentStage !== "Completed" && cIdx !== -1 && order.indexOf("SuperAdmin") > cIdx) return "";
      if (saAction) {
        if (saAction.action_type.includes("Reject")) return "Rejected";
        if (saAction.action_type.includes("Bypass")) return "Bypassed";
        return "Approved";
      }
      if (b.current_stage === "Completed" && (b.overall_status === "PASS" || b.overall_status === "Approved")) return "Approved";
      if (b.current_stage === "Completed" && (b.overall_status === "FAIL" || b.overall_status === "Rejected")) {
        if (resolvedRejectionBy === "SuperAdmin" || resolvedRejectionBy === "Super Admin") return "Rejected";
        return "Bypassed";
      }
      if (b.current_stage === "SuperAdmin") return "Pending";
      return "";
    })(),
    "SA_Remark": safeActionRemark("SuperAdmin", saAction),
    approval_history: approvalHistory,

    // Section A (Basic & Identification)
    "A1. Billed To": b.a1_billed_to || "N/A",
    "A2. Our Name Correct": b.a2_our_name_correct || "",
    "A3. Address Present": b.a3_address_present || "",
    "A4. Our Address": b.a4_our_address || "",
    "A5. Address Correct": b.a5_address_correct || "",
    "A6. PAN Present": b.a6_pan_present || "",
    "A7. Our PAN": b.a7_our_pan || "",
    "A8. PAN Correct": b.a8_pan_correct || "",
    "A9. GST Present": b.a9_gst_present || "",
    "A10. Our GST": b.a10_our_gst || "",
    "A10. Our GST No": b.a10_our_gst || "",
    "A11. GST Correct": b.a11_gst_correct || "",
    "A12. Invoice Date": b.a12_invoice_date || "N/A",
    "A13. Invoice Number": b.a13_invoice_number || b.invoice_unique_id || "N/A",
    "A14. Vendor Name": b.a14_vendor_name || "N/A",
    "A15. Vendor Address": b.a15_vendor_address || "",
    "A16. Bill Description": b.a16_bill_description || "",
    "A17. Notes": b.a17_notes || "",
    "A18. Rev/Capital": b.a18_rev_capital || "",
    "A18. Rev / Capital": b.a18_rev_capital || "",
    "A19. Ledger Name": b.a19_ledger_name || "",
    "A20. Basic Amount": Number(b.a20_basic_amount) || 0,
    "A21. Invoice Type": b.a21_invoice_type || "",
    "A22. Final Invoice By": b.a22_final_invoice_by || "",
    "A23. First Time Vendor": b.a23_first_time_vendor || "",
    "A24. Amount Justified": b.a24_amount_justified || "",

    // Section B (TDS Compliance)
    "B1. TDS Applicable": b.b1_tds_applicable || "",
    "B2. Vendor PAN Avail": b.b2_vendor_pan_avail || "",
    "B3. Vendor PAN": b.b3_vendor_pan || "",
    "B4. PAN Inoperative": b.b4_pan_inoperative || "",
    "B5. Vendor Entity Type": b.b5_vendor_entity_type || "",
    "B5. Entity Type": b.b5_vendor_entity_type || "",
    "B6. TDS Section": b.b6_tds_section || "",
    "B7. TDS Rate": b.b7_tds_rate || "",
    "B8. TDS Amount": Number(b.b8_tds_amount) || 0,

    // Section C (GST Compliance)
    "C1. GST Charged": b.c1_gst_charged || "",
    "C2. Vendor GST Avail": b.c2_vendor_gst_avail || "",
    "C3. Vendor GST No": b.c3_vendor_gst_no || "",
    "C4. Taxpayer Type": b.c4_taxpayer_type || "",
    "C5. Comp GST Wrong": b.c5_comp_gst_wrong || "",
    "C6. GST Returns Filed": b.c6_gst_returns_filed || "",
    "C7. Our GST Correct": b.c7_our_gst_correct || "",
    "C8. Place of Supply": b.c8_place_of_supply || "",
    "C9. Correct GST Type": b.c9_correct_gst_type || "",
    "C10. Prior GST Pending": b.c10_prior_gst_pending || "",
    "C11. Blocked Credit": b.c11_blocked_credit || "",

    // Section D (Process & Final)
    "D1. Final Payable Amt": Number(b.d1_final_payable_amt) || 0,
    "D1. Final Payable": Number(b.d1_final_payable_amt) || 0,
    "D2. Invoice By": b.d2_invoice_by || "",
    "D3. Received Via": b.d3_received_via || "",
    "D4. HOD Name": b.d4_hod_name || "",
    "D5. HOD Approval": b.d5_hod_approval || "",
    "D6. HOD Screenshot": b.d6_hod_screenshot || "",
    "D7. Arvind/Alok Apprvl": b.d7_arvind_alok_apprvl || "",
    "D8. Arvind/Alok SS": b.d8_arvind_alok_ss || "",
    "D9. Update Person": b.d9_update_person || "",
    "D10. Update Email": b.d10_update_email || "",
    "D11. Narration": getCleanNarration(b.d11_narration),

    Current_Stage: b.current_stage || (isNew ? "New" : ""),
    "Close at": b.close_at || ""
  };
}

// Map role to standard default dashboard page
function getRoleDashboard(role) {
  const clean = (role || "").trim().toLowerCase();
  switch (clean) {
    case "biller": return "biller.html";
    case "hod": return "hod.html";
    case "account": return "account.html";
    case "finance": return "finance.html";
    case "cfo": return "cfo.html";
    case "superadmin": return "superadmin.html";
    case "billing": return "billing.html";
    default: return "index.html";
  }
}

// ─────────────────────────────────────────────
// 3. Auth Token Verification Middleware
// ─────────────────────────────────────────────
async function verifyAuth(supabase, token) {
  if (!token) return { valid: false, message: "Authentication token required" };

  const { data: session, error: sessionErr } = await supabase
    .from("sessions")
    .select("*")
    .eq("token", token)
    .single();

  if (sessionErr || !session) {
    return { valid: false, message: "Invalid or expired session. Please log in again." };
  }

  if (new Date() > new Date(session.expires_at)) {
    await supabase.from("sessions").delete().eq("token", token);
    return { valid: false, message: "Session expired. Please log in again." };
  }

  const { data: user, error: userErr } = await supabase
    .from("users")
    .select("id, user_id, name, email, role, department, status")
    .eq("email", session.email)
    .single();

  if (userErr || !user || user.status !== "Active") {
    await supabase.from("sessions").delete().eq("token", token);
    return { valid: false, message: "User account is inactive or not found." };
  }

  return { valid: true, user };
}

// System Audit Logger
async function logAudit(supabase, action, email, details) {
  try {
    await supabase.from("audit_log").insert({
      action,
      user_email: email || "system",
      details: typeof details === "object" ? JSON.stringify(details) : String(details),
      system_user_name: "SupaApp-Backend"
    });
  } catch (err) {
    console.warn("[AuditLog Warning]", err.message);
  }
}

// ─────────────────────────────────────────────
// 4. Main Vercel Serverless Handler
// ─────────────────────────────────────────────
module.exports = async function handler(req, res) {
  // CORS Headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  let body = {};
  if (typeof req.body === "string") {
    try { body = JSON.parse(req.body); } catch (_) { body = {}; }
  } else if (typeof req.body === "object" && req.body !== null) {
    body = req.body;
  }
  const params = { ...req.query, ...body };
  const action = params.action || "";
  const token = params.token || req.headers.authorization?.replace(/^Bearer\s+/i, "") || "";

  let supabase;
  try {
    supabase = getSupabase();
  } catch (initErr) {
    return Response.error(res, initErr.message, 500);
  }

  try {
    // ═══════════════════════════════════════════
    // PUBLIC ACTIONS (No Token Required)
    // ═══════════════════════════════════════════
    if (action === "ping") {
      return Response.success(res, { status: "Active", timestamp: new Date().toISOString() }, "SupaApp API Online");
    }

    if (action === "login") {
      const email = (params.email || "").toString().trim().toLowerCase();
      const password = (params.password || "").toString();

      if (!email || !password) {
        return Response.error(res, "Email and password are required.");
      }

      const { data: user, error } = await supabase
        .from("users")
        .select("*")
        .eq("email", email)
        .single();

      if (error || !user) {
        await logAudit(supabase, "LOGIN_FAILED", email, "User not found");
        return Response.error(res, "Invalid email or password.");
      }

      if (user.status !== "Active") {
        await logAudit(supabase, "LOGIN_FAILED", email, `Account status: ${user.status}`);
        return Response.error(res, `Account is ${user.status}. Please contact Admin.`);
      }

      const inputHash = hashPassword(password);
      if (inputHash !== user.password_hash) {
        await logAudit(supabase, "LOGIN_FAILED", email, "Incorrect password");
        return Response.error(res, "Invalid email or password.");
      }

      const sessionToken = generateToken(user);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      await supabase.from("sessions").insert({
        token: sessionToken,
        user_id: user.id,
        email: user.email,
        role: user.role,
        department: user.department || "General",
        expires_at: expiresAt
      });

      await supabase.from("users").update({ last_login: new Date().toISOString() }).eq("id", user.id);
      await logAudit(supabase, "LOGIN_SUCCESS", user.email, `Logged in with role: ${user.role} (${user.department})`);

      return Response.success(res, {
        token: sessionToken,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        dashboard: getRoleDashboard(user.role)
      }, "Login successful");
    }

    // ═══════════════════════════════════════════
    // AUTHENTICATED ACTIONS (Token Required)
    // ═══════════════════════════════════════════
    const auth = await verifyAuth(supabase, token);
    if (!auth.valid) {
      return Response.error(res, auth.message, 401);
    }
    const user = auth.user;

    switch (action) {
      // ── Core Auth Actions ──
      case "logout": {
        await supabase.from("sessions").delete().eq("token", token);
        await logAudit(supabase, "LOGOUT", user.email, "Logged out");
        return Response.success(res, {}, "Logged out successfully");
      }

      case "getProfile": {
        return Response.success(res, {
          id: user.id,
          userId: user.user_id,
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department,
          dashboard: getRoleDashboard(user.role)
        });
      }

      case "changePassword": {
        const oldPassword = (params.oldPassword || "").toString();
        const newPassword = (params.newPassword || "").toString();

        if (!oldPassword) {
          return Response.error(res, "Please enter your current password.", 400);
        }
        if (!newPassword || newPassword.length < 6) {
          return Response.error(res, "New password must be at least 6 characters.", 400);
        }

        // Query user account robustly by id or email
        let query = supabase.from("users").select("id, email, password_hash");
        if (user.id) {
          query = query.eq("id", user.id);
        } else {
          query = query.eq("email", user.email);
        }
        const { data: dbUser, error: dbErr } = await query.maybeSingle();

        if (dbErr || !dbUser) {
          return Response.error(res, "User account not found. Please log in again.", 404);
        }

        const oldHash = hashPassword(oldPassword);
        const oldTrimmedHash = hashPassword(oldPassword.trim());
        const isMatch = (dbUser.password_hash === oldHash) ||
                        (dbUser.password_hash === oldTrimmedHash) ||
                        (dbUser.password_hash === oldPassword) ||
                        (dbUser.password_hash === oldPassword.trim());

        if (!isMatch) {
          return Response.error(res, "Current password is incorrect.", 400);
        }

        const newHash = hashPassword(newPassword.trim());
        const { error: updateErr } = await supabase
          .from("users")
          .update({ password_hash: newHash })
          .eq("id", dbUser.id);

        if (updateErr) {
          return Response.error(res, "Failed to update password: " + updateErr.message, 500);
        }

        await logAudit(supabase, "PASSWORD_CHANGED", user.email, "Password changed successfully");
        return Response.success(res, {}, "Password changed successfully");
      }

      case "getUsersByRole": {
        const targetRole = params.role || "";
        let query = supabase.from("users").select("id, name, email, role, department").eq("status", "Active");
        if (targetRole) query = query.eq("role", targetRole);
        const { data: userList } = await query;
        return Response.success(res, { users: userList || [] });
      }

      case "getHODs": {
        const { data: hodList } = await supabase
          .from("users")
          .select("id, name, email, department")
          .eq("role", "HOD")
          .eq("status", "Active");
        return Response.success(res, { hods: hodList || [] });
      }

      // ── Dashboard Statistics ──
      case "getDashboardStats":
      case "getBillerStats": {
        // Raw bills count
        const { count: newCount } = await supabase
          .from("invoices")
          .select("id", { count: "exact", head: true })
          .eq("biller_status", "New");

        // Master pipeline counts
        const { data: masterBills } = await supabase
          .from("master_invoices")
          .select("current_stage, overall_status, a20_basic_amount, department, assigned_hod_email");

        let filteredMaster = masterBills || [];
        // HOD sees only their department/assigned bills
        if (user.role === "HOD") {
          filteredMaster = filteredMaster.filter(b => b.assigned_hod_email === user.email || b.department === user.department);
        }

        let sent = 0, approved = 0, rejected = 0, totalAmount = 0, actionNeeded = 0;
        filteredMaster.forEach(b => {
          totalAmount += Number(b.a20_basic_amount) || 0;
          if (b.current_stage === "Account") {
            actionNeeded++;
          }
          if (b.current_stage !== "Completed") {
            sent++;
          } else {
            if (b.overall_status === "FAIL" || b.overall_status === "Rejected") {
              rejected++;
            } else {
              approved++;
            }
          }
        });

        return Response.success(res, {
          total: (newCount || 0) + filteredMaster.length,
          newBills: newCount || 0,
          pending: sent,
          sent: sent,
          approved: approved,
          pass: approved,
          review: user.role === "Account" ? actionNeeded : sent,
          actionNeeded: actionNeeded,
          fail: rejected,
          rejected: rejected,
          totalAmount: totalAmount
        });
      }

      case "syncBillerQueue": {
        const { count: newCount } = await supabase
          .from("invoices")
          .select("id", { count: "exact", head: true })
          .eq("biller_status", "New");
        return Response.success(res, { count: newCount || 0 });
      }

      // ── Biller Specific Operations ──
      case "getBillerQueue": {
        const { data: newBills } = await supabase
          .from("invoices")
          .select("*")
          .eq("biller_status", "New")
          .order("created_at", { ascending: false });

        const { data: masterBills } = await supabase
          .from("master_invoices")
          .select("*")
          .order("created_at", { ascending: false });

        const masterIds = (masterBills || []).map(b => b.invoice_unique_id).filter(Boolean);
        const masterUniqueIdSet = new Set(masterIds);

        // 🛡️ Collision Auto-Repair: If any new intake bill has an ID that already exists in master_invoices, fix it now!
        for (const nb of (newBills || [])) {
          if (nb.invoice_unique_id && masterUniqueIdSet.has(nb.invoice_unique_id)) {
            const freshId = await generateNextInvoiceUniqueId(supabase);
            console.warn(`[getBillerQueue] Auto-fixing colliding invoice_unique_id for intake row ${nb.id}: was ${nb.invoice_unique_id}, now ${freshId}`);
            await supabase.from("invoices").update({ invoice_unique_id: freshId }).eq("id", nb.id);
            nb.invoice_unique_id = freshId;
          }
        }

        let approvalsMap = {};
        if (masterIds.length > 0) {
          const { data: allApprovals } = await supabase
            .from("invoice_approvals")
            .select("*")
            .in("invoice_unique_id", masterIds)
            .order("action_taken_at", { ascending: true });
          (allApprovals || []).forEach(a => {
            if (!approvalsMap[a.invoice_unique_id]) approvalsMap[a.invoice_unique_id] = [];
            approvalsMap[a.invoice_unique_id].push(a);
          });
        }

        const formattedNew = (newBills || []).map(b => formatInvoiceForUI(b, true));
        const formattedMaster = (masterBills || []).map(b => formatInvoiceForUI(b, false, approvalsMap[b.invoice_unique_id] || []));
        const combined = [...formattedNew, ...formattedMaster];

        return Response.success(res, {
          queue: combined,
          invoices: formattedNew,
          masterInvoices: formattedMaster,
          total: combined.length
        });
      }

      case "updateBillReview":
      case "updateInvoiceFields": {
        const id = params.queueRowIndex || params.id;
        const fields = params.fields || {};

        if (!id) return Response.error(res, "Invoice ID required");

        // 🛡️ SECURITY RULE: Biller ke alawa aur koi bhi user bill data edit nahi kar sakta!
        if (user.role !== "Biller") {
          return Response.error(res, "Unauthorized: Only Biller can modify invoice fields.", 403);
        }

        // 🛡️ LOCK RULE: Biller ek bar bill aage send kar dega approval ke liye, phir usme koi change nahi ho sakta!
        const { data: rawBill, error: findErr } = await supabase
          .from("invoices")
          .select("id, biller_status")
          .eq("id", id)
          .single();

        if (findErr || !rawBill) {
          return Response.error(res, "Locked: This bill has already been submitted for approval and is permanently locked.", 403);
        }

        if (rawBill.biller_status !== "New") {
          return Response.error(res, `Locked: Bill has already been forwarded (${rawBill.biller_status}) and cannot be modified.`, 403);
        }

        // Convert UI field names (e.g. "A1. Billed To", "A20. Basic Amount") to exact DB snake_case columns
        const updatePayload = mapFieldsToDbPayload(fields);

        if (Object.keys(updatePayload).length === 0) {
          return Response.success(res, {}, "No fields to update");
        }

        // Update ONLY in raw intake 'invoices' table where biller_status is 'New'
        const { error: invErr } = await supabase
          .from("invoices")
          .update(updatePayload)
          .eq("id", id);

        if (invErr) {
          console.error("[Update Raw Invoice Error]", invErr);
          return Response.error(res, `Failed to update invoice: ${invErr.message}`);
        }

        return Response.success(res, { id, updated: updatePayload }, "Invoice updated successfully");
      }

      case "deleteNewBill": {
        const id = params.queueRowIndex || params.id;
        if (!id) return Response.error(res, "Invoice ID required");

        const { data: bill } = await supabase.from("invoices").select("biller_status").eq("id", id).single();
        if (!bill || bill.biller_status !== "New") {
          return Response.error(res, "Only new pending bills can be deleted.");
        }

        await supabase.from("invoices").delete().eq("id", id);
        await logAudit(supabase, "DELETE_BILL", user.email, `Deleted raw invoice ID: ${id}`);
        return Response.success(res, {}, "Invoice deleted successfully");
      }

      case "sendBillForApproval": {
        const id = params.queueRowIndex || params.id;
        const dept = params.department || "General";
        const hodEmail = params.hodEmail || params.targetPerson || "";
        const hodName = params.hodName || hodEmail.split("@")[0] || "";
        const remark = params.remark || params.notes || "Sent for approval";
        const rawFields = params.updatedFields || params.fields || {};
        const updatePayload = mapFieldsToDbPayload(rawFields);

        if (!id) return Response.error(res, "Invoice ID required");

        const { data: rawBill, error: fetchErr } = await supabase
          .from("invoices")
          .select("*")
          .eq("id", id)
          .single();

        if (fetchErr || !rawBill) {
          return Response.error(res, "Invoice not found in raw intake queue.");
        }

        // Merge raw bill with any edited fields
        const billData = { ...rawBill, ...updatePayload };

        // Ensure unique ID exists and does not collide with a different bill in master_invoices!
        let uniqueId = billData.invoice_unique_id;
        if (!uniqueId) {
          uniqueId = await generateNextInvoiceUniqueId(supabase);
        } else {
          // Check if this uniqueId is already taken by a DIFFERENT bill in master_invoices
          const { data: existingInMaster } = await supabase
            .from("master_invoices")
            .select("id, invoice_unique_id")
            .eq("invoice_unique_id", uniqueId)
            .maybeSingle();

          if (existingInMaster && existingInMaster.id !== rawBill.id) {
            console.warn(`[sendBillForApproval] Collision detected: ${uniqueId} already exists in master_invoices (ID: ${existingInMaster.id}). Generating a fresh unique ID...`);
            uniqueId = await generateNextInvoiceUniqueId(supabase);
            await supabase.from("invoices").update({ invoice_unique_id: uniqueId }).eq("id", rawBill.id);
          }
        }

        // Next stage defaults to targetRole or HOD (or Account if HOD not assigned/bypassed)
        const targetRole = params.targetRole || (hodEmail ? "HOD" : "Account");
        const nextStage = ["HOD", "Account", "Finance", "CFO", "SuperAdmin"].includes(targetRole)
          ? targetRole
          : (hodEmail ? "HOD" : "Account");

        // Insert into Master Invoices
        const masterPayload = {
          invoice_unique_id: uniqueId,
          current_stage: nextStage,
          department: dept,
          assigned_hod_email: hodEmail,
          assigned_hod_name: hodName,
          timestamp: billData.timestamp || new Date().toISOString(),
          email_from: billData.email_from,
          email_subject: billData.email_subject,
          attachment_name: billData.attachment_name,
          drive_url: billData.drive_url,
          
          // Section A
          a1_billed_to: billData.a1_billed_to || "N/A",
          a2_our_name_correct: billData.a2_our_name_correct || "",
          a3_address_present: billData.a3_address_present || "",
          a4_our_address: billData.a4_our_address || "",
          a5_address_correct: billData.a5_address_correct || "",
          a6_pan_present: billData.a6_pan_present || "",
          a7_our_pan: billData.a7_our_pan || "",
          a8_pan_correct: billData.a8_pan_correct || "",
          a9_gst_present: billData.a9_gst_present || "",
          a10_our_gst: billData.a10_our_gst || "",
          a11_gst_correct: billData.a11_gst_correct || "",
          a12_invoice_date: billData.a12_invoice_date || "N/A",
          a13_invoice_number: billData.a13_invoice_number || uniqueId,
          a14_vendor_name: billData.a14_vendor_name || "N/A",
          a15_vendor_address: billData.a15_vendor_address || "",
          a16_bill_description: billData.a16_bill_description || "",
          a17_notes: billData.a17_notes || "",
          a18_rev_capital: billData.a18_rev_capital || "",
          a19_ledger_name: billData.a19_ledger_name || "",
          a20_basic_amount: Number(billData.a20_basic_amount) || 0,
          a21_invoice_type: billData.a21_invoice_type || "",
          a22_final_invoice_by: billData.a22_final_invoice_by || "",
          a23_first_time_vendor: billData.a23_first_time_vendor || "",
          a24_amount_justified: billData.a24_amount_justified || "",
          
          // Section B
          b1_tds_applicable: billData.b1_tds_applicable || "",
          b2_vendor_pan_avail: billData.b2_vendor_pan_avail || "",
          b3_vendor_pan: billData.b3_vendor_pan || "",
          b4_pan_inoperative: billData.b4_pan_inoperative || "",
          b5_vendor_entity_type: billData.b5_vendor_entity_type || "",
          b6_tds_section: billData.b6_tds_section || "",
          b7_tds_rate: billData.b7_tds_rate || "",
          b8_tds_amount: Number(billData.b8_tds_amount) || 0,

          // Section C
          c1_gst_charged: billData.c1_gst_charged || "",
          c2_vendor_gst_avail: billData.c2_vendor_gst_avail || "",
          c3_vendor_gst_no: billData.c3_vendor_gst_no || "",
          c4_taxpayer_type: billData.c4_taxpayer_type || "",
          c5_comp_gst_wrong: billData.c5_comp_gst_wrong || "",
          c6_gst_returns_filed: billData.c6_gst_returns_filed || "",
          c7_our_gst_correct: billData.c7_our_gst_correct || "",
          c8_place_of_supply: billData.c8_place_of_supply || "",
          c9_correct_gst_type: billData.c9_correct_gst_type || "",
          c10_prior_gst_pending: billData.c10_prior_gst_pending || "",
          c11_blocked_credit: billData.c11_blocked_credit || "",

          // Section D
          d1_final_payable_amt: Number(billData.d1_final_payable_amt) || Number(billData.a20_basic_amount) || 0,
          d2_invoice_by: billData.d2_invoice_by || "",
          d3_received_via: billData.d3_received_via || "Web Upload",
          d4_hod_name: hodName || billData.d4_hod_name || "",
          d5_hod_approval: billData.d5_hod_approval || "",
          d6_hod_screenshot: billData.d6_hod_screenshot || "",
          d7_arvind_alok_apprvl: billData.d7_arvind_alok_apprvl || "",
          d8_arvind_alok_ss: billData.d8_arvind_alok_ss || "",
          d9_update_person: user.name,
          d10_update_email: user.email,
          d11_narration: billData.d11_narration || remark || "",
          red_flags: billData.red_flags || "",
          overall_status: "REVIEW",
          close_at: null
        };

        const { error: insertErr } = await supabase.from("master_invoices").upsert(masterPayload, { onConflict: "invoice_unique_id" });
        if (insertErr) {
          return Response.error(res, `Failed to copy to Master: ${insertErr.message}`);
        }

        // Get latest cycle number if re-submitting an invoice
        const { data: lastAppr } = await supabase
          .from("invoice_approvals")
          .select("cycle_no")
          .eq("invoice_unique_id", uniqueId)
          .order("cycle_no", { ascending: false })
          .limit(1);
        const nextCycle = (lastAppr && lastAppr.length > 0 && lastAppr[0].cycle_no) ? lastAppr[0].cycle_no + 1 : 1;

        // Insert Biller submission into invoice_approvals audit
        await supabase.from("invoice_approvals").insert({
          invoice_unique_id: uniqueId,
          cycle_no: nextCycle,
          stage: "Biller",
          approver_name: user.name,
          approver_email: user.email,
          approver_role: "Biller",
          action_type: "Submitted",
          next_stage: nextStage,
          target_assignee: hodEmail || `${nextStage} Team`,
          received_at: new Date().toISOString(),
          action_taken_at: new Date().toISOString(),
          remark: remark
        });

        // 🗑️ Move Complete: Delete from raw intake invoices table
        const { error: delErr } = await supabase.from("invoices").delete().eq("id", id);
        if (delErr) {
          console.warn("[sendBillForApproval] Warning deleting from invoices table:", delErr.message);
        }

        await logAudit(supabase, "SUBMIT_FOR_APPROVAL", user.email, `Moved ${uniqueId} from invoices to master_invoices (${nextStage}, ${dept})`);
        return Response.success(res, { invoiceUniqueId: uniqueId }, "Invoice submitted for approval successfully");
      }

      // ── Approval Queue (HOD, Account, Finance, CFO, SuperAdmin) ──
      case "getApprovalQueue":
      case "getInvoices": {
        if (params.stage === "Biller") {
          const { data: newBills, error: billerErr } = await supabase
            .from("invoices")
            .select("*")
            .eq("biller_status", "New")
            .order("created_at", { ascending: false });
          if (billerErr) return Response.error(res, billerErr.message);
          const formattedBiller = (newBills || []).map(b => formatInvoiceForUI(b, true));
          return Response.success(res, { invoices: formattedBiller, queue: formattedBiller, total: formattedBiller.length });
        }

        let query = supabase.from("master_invoices").select("*");

        // Role-based Queue Filters:
        if (user.role === "HOD") {
          // 🛡️ CRITICAL: HOD ONLY sees bills assigned to them or their department
          if (params.stage && params.stage !== "All") {
            query = query.eq("current_stage", params.stage);
          }
          if (user.department && user.department !== "All") {
            query = query.or(`assigned_hod_email.eq.${user.email},department.eq.${user.department}`);
          } else {
            query = query.eq("assigned_hod_email", user.email);
          }
        } else if (user.role === "Account") {
          // Account can view all invoices or filter by stage (HOD, Account, Finance, CFO, Completed, All)
          if (params.stage && params.stage !== "All") {
            query = query.eq("current_stage", params.stage);
          } else if (action === "getApprovalQueue" && !params.stage) {
            // Default queue only if no stage requested
            query = query.eq("current_stage", "Account");
          }
        } else if (user.role === "Finance") {
          // Finance can view all invoices or filter by stage (HOD, Account, Finance, CFO, Completed, All)
          if (params.stage && params.stage !== "All") {
            query = query.eq("current_stage", params.stage);
          } else if (action === "getApprovalQueue" && !params.stage) {
            // Default queue only if no stage requested
            query = query.eq("current_stage", "Finance");
          }
        } else if (user.role === "CFO") {
          // CFO is executive monitoring — can view all pipeline invoices or filter by stage
          if (params.stage && params.stage !== "All") {
            query = query.eq("current_stage", params.stage);
          } else if (action === "getApprovalQueue" && !params.stage) {
            // Default approval queue for CFO
            query = query.eq("current_stage", "CFO");
          }
        } else if (user.role === "SuperAdmin") {
          // SuperAdmin can filter by requested stage or default to SuperAdmin pending queue
          if (params.stage && params.stage !== "All") {
            query = query.eq("current_stage", params.stage);
          } else if (action === "getApprovalQueue" && !params.stage) {
            query = query.eq("current_stage", "SuperAdmin");
          }
        }

        const { data: queue, error } = await query.order("created_at", { ascending: false });
        if (error) return Response.error(res, error.message);

        const queueIds = (queue || []).map(b => b.invoice_unique_id).filter(Boolean);
        let approvalsMap = {};
        if (queueIds.length > 0) {
          const { data: allApprovals } = await supabase
            .from("invoice_approvals")
            .select("*")
            .in("invoice_unique_id", queueIds)
            .order("action_taken_at", { ascending: true });
          (allApprovals || []).forEach(a => {
            if (!approvalsMap[a.invoice_unique_id]) approvalsMap[a.invoice_unique_id] = [];
            approvalsMap[a.invoice_unique_id].push(a);
          });
        }

        // Format all 54 fields for frontend tables and review modals
        const formatted = (queue || []).map(b => formatInvoiceForUI(b, false, approvalsMap[b.invoice_unique_id] || []));

        return Response.success(res, { invoices: formatted, queue: formatted, total: formatted.length });
      }

      // ── Approval Decision (Approve / Reject / Bypass) ──
      case "approveBill": {
        const rawId = params.queueRowIndex || params.id || params.invoice_unique_id || params.invoiceNo;
        const id = (rawId && rawId !== "undefined" && rawId !== "null") ? String(rawId).trim() : (params.invoiceNo ? String(params.invoiceNo).trim() : "");
        const remark = params.note || params.remark || "Approved";
        const isBypass = params.bypass === true || params.bypassAccount === "true" || params.bypassAccount === true;
        const targetAssignee = params.targetAssignee || params.adminEmail || "";

        if (!id) return Response.error(res, "Invoice ID required");

        let { data: bill, error: findErr } = await supabase
          .from("master_invoices")
          .select("*")
          .eq("id", id)
          .maybeSingle();

        if (!bill) {
          const { data: billByUid } = await supabase
            .from("master_invoices")
            .select("*")
            .eq("invoice_unique_id", id)
            .maybeSingle();
          bill = billByUid;
        }

        if (!bill) {
          const { data: billByInvNo } = await supabase
            .from("master_invoices")
            .select("*")
            .eq("a13_invoice_number", id)
            .maybeSingle();
          bill = billByInvNo;
        }

        if (!bill && params.invoiceNo) {
          const { data: billByInvNo2 } = await supabase
            .from("master_invoices")
            .select("*")
            .eq("a13_invoice_number", String(params.invoiceNo).trim())
            .maybeSingle();
          bill = billByInvNo2;
        }

        if (!bill) return Response.error(res, "Invoice not found");

        // 🛡️ LOCKDOWN GUARD: If bill is already Completed or Rejected, it CANNOT be modified or approved!
        if (bill.current_stage === "Completed" || bill.overall_status === "FAIL" || bill.overall_status === "Rejected") {
          return Response.error(res, `Locked: This invoice is already ${bill.overall_status === "FAIL" ? "Rejected" : "Completed"} and cannot be modified.`, 403);
        }

        // 🛡️ STAGE LOCKDOWN: Standard roles cannot act if the bill is not at their stage or was bypassed
        if (user.role !== "SuperAdmin") {
          if (user.role === "CFO") {
            // CFO has bypass authority for earlier stages and CFO stage
          } else if (bill.current_stage !== user.role) {
            return Response.error(res, `Locked: This invoice is currently at '${bill.current_stage}' stage (your stage was bypassed or already completed) and cannot be modified.`, 403);
          }
        }

        const PIPELINE = ["Received", "Biller", "HOD", "Account", "Finance", "CFO", "SuperAdmin", "Completed"];
        const ACTION_STAGES = ["HOD", "Account", "Finance", "CFO", "SuperAdmin"];
        const ALLOWED_NEXT_STAGES = ["HOD", "Account", "Finance", "CFO", "SuperAdmin", "Completed"];
        const NEXT_STAGE_MAP = {
          Biller: "HOD",
          HOD: "Account",
          Account: "Finance",
          Finance: "CFO",
          CFO: "SuperAdmin",
          SuperAdmin: "Completed"
        };

        // Determine Next Stage in Pipeline:
        // Biller -> HOD -> Account -> Finance -> CFO -> SuperAdmin -> Completed
        let nextStage = "";
        let actionType = isBypass ? "Approved (Bypass)" : "Approved";
        const requestedTargetStage = (params.targetStage || "").toString().trim();

        if (isBypass && requestedTargetStage && requestedTargetStage.toUpperCase() !== "NEXT") {
          if (!ALLOWED_NEXT_STAGES.includes(requestedTargetStage)) {
            return Response.error(
              res,
              `Invalid target stage '${requestedTargetStage}'. Allowed stages: ${ALLOWED_NEXT_STAGES.join(", ")}`,
              400
            );
          }
          nextStage = requestedTargetStage;
        } else {
          nextStage = NEXT_STAGE_MAP[(bill.current_stage || "").trim()] || "";
          if (!nextStage) {
            return Response.error(
              res,
              `Cannot determine next stage from '${bill.current_stage || "Unknown"}'. Please select an explicit target stage.`,
              400
            );
          }
        }

        const updatePayload = {
          current_stage: nextStage
        };

        if (nextStage === "Completed") {
          updatePayload.overall_status = "PASS";
          updatePayload.send_for_billing_at = new Date().toISOString();
          // Leave close_at as null so biller sees it as Open until manually closed
          updatePayload.close_at = null;
        }

        const { error: updateErr } = await supabase.from("master_invoices").update(updatePayload).eq("id", bill.id);
        if (updateErr) {
          return Response.error(res, `Failed to update invoice stage: ${updateErr.message}`, 500);
        }

        const resolvedTargetAssignee = targetAssignee || (
          nextStage === "HOD" && bill.assigned_hod_email
            ? bill.assigned_hod_email
            : nextStage === "Completed"
              ? "Completed"
              : `${nextStage} Team`
        );

        // Record in normalized invoice_approvals audit table
        const { error: approvalErr } = await supabase.from("invoice_approvals").insert({
          invoice_unique_id: bill.invoice_unique_id,
          cycle_no: 1,
          stage: user.role,
          approver_name: user.name,
          approver_email: user.email,
          approver_role: user.role,
          action_type: actionType,
          next_stage: nextStage,
          target_assignee: resolvedTargetAssignee,
          received_at: bill.updated_at || new Date().toISOString(),
          action_taken_at: new Date().toISOString(),
          remark: remark
        });
        if (approvalErr) {
          console.error("[approveBill] invoice_approvals insert error:", approvalErr.message);
        }

        // If this action was a bypass that jumped over stages, mark intermediate skipped stages as Bypassed
        const fromIdx = PIPELINE.indexOf((bill.current_stage || "Biller").trim());
        const toIdx = PIPELINE.indexOf(nextStage);
        if (fromIdx !== -1 && toIdx > fromIdx) {
          const { data: existingApprovals } = await supabase
            .from("invoice_approvals")
            .select("stage")
            .eq("invoice_unique_id", bill.invoice_unique_id);
          const actedStages = new Set((existingApprovals || []).map(a => a.stage));
          actedStages.add(user.role);

          for (const s of ACTION_STAGES) {
            const sIdx = PIPELINE.indexOf(s);
            if (sIdx >= fromIdx && sIdx <= toIdx && s !== user.role && !actedStages.has(s)) {
              if (sIdx < toIdx || (nextStage === "Completed" && s !== user.role)) {
                await supabase.from("invoice_approvals").insert({
                  invoice_unique_id: bill.invoice_unique_id,
                  cycle_no: 1,
                  stage: s,
                  approver_name: `${user.name} (Override)`,
                  approver_email: user.email,
                  approver_role: user.role,
                  action_type: "Bypassed",
                  next_stage: nextStage,
                  target_assignee: resolvedTargetAssignee,
                  received_at: new Date().toISOString(),
                  action_taken_at: new Date().toISOString(),
                  remark: `Bypassed by ${user.role} (${user.name}): ${remark}`
                });
              }
            }
          }
        }

        await logAudit(supabase, `${user.role.toUpperCase()}_APPROVE`, user.email, `Approved ${bill.invoice_unique_id} -> ${nextStage}`);
        return Response.success(res, { nextStage }, `Bill approved and forwarded to ${nextStage}`);
      }

      case "rejectBill": {
        const rawId = params.queueRowIndex || params.id || params.invoice_unique_id || params.invoiceNo;
        const id = (rawId && rawId !== "undefined" && rawId !== "null") ? String(rawId).trim() : (params.invoiceNo ? String(params.invoiceNo).trim() : "");
        const remark = params.note || params.remark || params.reason || "Rejected";

        if (!id) return Response.error(res, "Invoice ID required");

        let { data: bill } = await supabase.from("master_invoices").select("*").eq("id", id).maybeSingle();
        if (!bill) {
          const { data: billByUid } = await supabase.from("master_invoices").select("*").eq("invoice_unique_id", id).maybeSingle();
          bill = billByUid;
        }
        if (!bill) {
          const { data: billByInvNo } = await supabase.from("master_invoices").select("*").eq("a13_invoice_number", id).maybeSingle();
          bill = billByInvNo;
        }
        if (!bill && params.invoiceNo) {
          const { data: billByInvNo2 } = await supabase.from("master_invoices").select("*").eq("a13_invoice_number", String(params.invoiceNo).trim()).maybeSingle();
          bill = billByInvNo2;
        }
        if (!bill) return Response.error(res, "Invoice not found");

        // 🛡️ LOCKDOWN GUARD: If bill is already Completed or Rejected, it CANNOT be rejected again or modified!
        if (bill.current_stage === "Completed" || bill.overall_status === "FAIL" || bill.overall_status === "Rejected") {
          return Response.error(res, `Locked: This invoice is already ${bill.overall_status === "FAIL" ? "Rejected" : "Completed"} and cannot be modified.`, 403);
        }

        if (user.role !== "SuperAdmin") {
          if (user.role === "CFO") {
            // CFO can reject
          } else if (bill.current_stage !== user.role) {
            return Response.error(res, `Locked: This invoice is currently at '${bill.current_stage}' stage and cannot be modified.`, 403);
          }
        }

        // Close invoice immediately with FAIL / Rejected status
        await supabase.from("master_invoices").update({
          current_stage: "Completed",
          overall_status: "FAIL",
          close_at: null
        }).eq("id", bill.id);

        const { data: existingApprovals } = await supabase
          .from("invoice_approvals")
          .select("stage")
          .eq("invoice_unique_id", bill.invoice_unique_id);
        const actedStages = new Set((existingApprovals || []).map(a => a.stage));
        actedStages.add(user.role);

        // Record the rejecting user's action
        await supabase.from("invoice_approvals").insert({
          invoice_unique_id: bill.invoice_unique_id,
          cycle_no: 1,
          stage: user.role,
          approver_name: user.name,
          approver_email: user.email,
          approver_role: user.role,
          action_type: "Rejected",
          next_stage: "Completed",
          received_at: bill.updated_at || new Date().toISOString(),
          action_taken_at: new Date().toISOString(),
          remark: remark
        });

        // Mark all remaining unacted stages in the pipeline as Bypassed so they don't remain pending!
        const ALL_ACTION_STAGES = ["HOD", "Account", "Finance", "CFO", "SuperAdmin"];
        for (const s of ALL_ACTION_STAGES) {
          if (!actedStages.has(s)) {
            await supabase.from("invoice_approvals").insert({
              invoice_unique_id: bill.invoice_unique_id,
              cycle_no: 1,
              stage: s,
              approver_name: `${user.name} (Override)`,
              approver_email: user.email,
              approver_role: user.role,
              action_type: "Bypassed",
              next_stage: "Completed",
              target_assignee: "N/A",
              received_at: new Date().toISOString(),
              action_taken_at: new Date().toISOString(),
              remark: `Bypassed due to rejection by ${user.role}`
            });
          }
        }

        await logAudit(supabase, `${user.role.toUpperCase()}_REJECT`, user.email, `Rejected ${bill.invoice_unique_id}`);
        return Response.success(res, {}, "Bill marked as rejected.");
      }

      // ── Biller Close / Reopen Actions ──
      case "toggleCloseBill": {
        const rawId = params.queueRowIndex || params.id || params.invoice_unique_id;
        if (!rawId) return Response.error(res, "Bill ID required", 400);

        let { data: bill } = await supabase.from("master_invoices").select("*").eq("id", rawId).maybeSingle();
        if (!bill) {
          const { data: billByUid } = await supabase.from("master_invoices").select("*").eq("invoice_unique_id", rawId).maybeSingle();
          bill = billByUid;
        }
        if (!bill) {
          const { data: billByInvNo } = await supabase.from("master_invoices").select("*").eq("a13_invoice_number", rawId).maybeSingle();
          bill = billByInvNo;
        }
        if (!bill) return Response.error(res, "Bill not found in Master Invoices", 404);

        const isCurrentlyClosed = Boolean(bill.close_at && bill.close_at !== "null" && bill.close_at !== "" && bill.close_at !== "—");
        const newCloseAt = isCurrentlyClosed ? null : new Date().toISOString();

        await supabase.from("master_invoices").update({
          close_at: newCloseAt
        }).eq("id", bill.id);

        await logAudit(supabase, isCurrentlyClosed ? "BILL_REOPEN" : "BILL_CLOSE", user.email, `${isCurrentlyClosed ? "Reopened" : "Closed"} bill ${bill.invoice_unique_id}`);

        return Response.success(res, {
          isClosed: !isCurrentlyClosed,
          closeAt: newCloseAt ? new Date(newCloseAt).toLocaleDateString("en-IN") : ""
        }, !isCurrentlyClosed ? "Bill marked as closed." : "Bill reopened successfully.");
      }

      case "bulkCloseBills": {
        const rows = params.rows || [];
        const isClosing = params.isClosing !== false;
        if (!Array.isArray(rows) || rows.length === 0) {
          return Response.error(res, "No bills provided", 400);
        }

        const newCloseAt = isClosing ? new Date().toISOString() : null;

        await supabase.from("master_invoices").update({
          close_at: newCloseAt
        }).in("id", rows);

        await logAudit(supabase, isClosing ? "BULK_CLOSE" : "BULK_REOPEN", user.email, `${isClosing ? "Closed" : "Reopened"} ${rows.length} bills`);

        return Response.success(res, {
          isClosed: isClosing,
          closeAt: newCloseAt ? new Date(newCloseAt).toLocaleDateString("en-IN") : ""
        }, `${rows.length} bill(s) ${isClosing ? "closed" : "reopened"} successfully.`);
      }

      // ── Timeline & Audit History ──
      case "getBillStatusHistory": {
        const rawId = params.invoice_unique_id || params.invoiceNumber;
        if (!rawId) return Response.error(res, "Invoice Unique ID required");

        const cleanId = String(rawId).trim();
        let targetUid = cleanId;

        // Try to find the canonical invoice_unique_id if an invoice number or row id was provided
        const { data: bill } = await supabase
          .from("master_invoices")
          .select("invoice_unique_id")
          .or(`invoice_unique_id.eq.${cleanId},a13_invoice_number.eq.${cleanId},id.eq.${cleanId}`)
          .maybeSingle();

        if (bill && bill.invoice_unique_id) {
          targetUid = bill.invoice_unique_id;
        }

        const { data: timeline } = await supabase
          .from("invoice_approvals")
          .select("*")
          .eq("invoice_unique_id", targetUid)
          .order("action_taken_at", { ascending: true });

        return Response.success(res, { timeline: timeline || [] });
      }

      case "getAuditLog": {
        if (!["SuperAdmin", "Admin"].includes(user.role)) {
          return Response.error(res, "Unauthorized to view audit logs", 403);
        }
        const { data: logs } = await supabase
          .from("audit_log")
          .select("*")
          .order("timestamp", { ascending: false })
          .limit(params.limit ? parseInt(params.limit) : 200);

        return Response.success(res, { logs: logs || [] });
      }

      case "getRedFlagInvoices": {
        let query = supabase.from("master_invoices").select("*").neq("red_flags", "").not("red_flags", "is", null);
        if (user.role === "HOD") {
          query = query.or(`assigned_hod_email.eq.${user.email},department.eq.${user.department}`);
        }
        const { data: flags } = await query;
        return Response.success(res, { redFlags: flags || [] });
      }

      // ── User Management (SuperAdmin / Admin) ──
      case "getUsers": {
        if (!["SuperAdmin", "Admin"].includes(user.role)) {
          return Response.error(res, "Unauthorized", 403);
        }
        const { data: userList } = await supabase
          .from("users")
          .select("id, user_id, name, email, role, department, status, created_at, last_login")
          .order("created_at", { ascending: false });

        return Response.success(res, { users: userList || [] });
      }

      case "createUser": {
        if (!["SuperAdmin", "Admin"].includes(user.role)) {
          return Response.error(res, "Unauthorized", 403);
        }
        const { name, email, password, role, department } = params;
        if (!name || !email || !password || !role) {
          return Response.error(res, "Name, email, password, and role are required");
        }

        const newUser = {
          user_id: `USR${Date.now()}`,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password_hash: hashPassword(password),
          role: role.trim(),
          department: department ? department.trim() : "General",
          status: "Active",
          created_by: user.email
        };

        const { error } = await supabase.from("users").insert(newUser);
        if (error) return Response.error(res, `Failed to create user: ${error.message}`);

        await logAudit(supabase, "CREATE_USER", user.email, `Created user: ${newUser.email} (${newUser.role})`);
        return Response.success(res, {}, "User created successfully");
      }

      case "deleteUser": {
        if (user.role !== "SuperAdmin") return Response.error(res, "Unauthorized", 403);
        const { email } = params;
        if (email === user.email) return Response.error(res, "Cannot delete your own account");

        await supabase.from("users").delete().eq("email", email);
        await logAudit(supabase, "DELETE_USER", user.email, `Deleted user: ${email}`);
        return Response.success(res, {}, "User deleted");
      }

      case "toggleUserStatus": {
        if (!["SuperAdmin", "Admin"].includes(user.role)) return Response.error(res, "Unauthorized", 403);
        const { email, status } = params;
        const newStatus = status === "Active" ? "Inactive" : "Active";
        await supabase.from("users").update({ status: newStatus }).eq("email", email);
        return Response.success(res, { status: newStatus }, `User status updated to ${newStatus}`);
      }

      case "updateUser": {
        if (!["SuperAdmin", "Admin"].includes(user.role)) return Response.error(res, "Unauthorized", 403);
        const { email, userId, name, role, department, password, status } = params;
        const targetEmail = email || (params.user && params.user.email);
        const targetId = userId || params.id;

        if (!targetEmail && !targetId) {
          return Response.error(res, "User email or userId required for update");
        }

        const updates = {};
        if (name) updates.name = name.trim();
        if (role) updates.role = role.trim();
        if (department !== undefined) updates.department = department.trim();
        if (status) updates.status = status.trim();
        if (password && password.trim()) updates.password_hash = hashPassword(password.trim());

        let query = supabase.from("users").update(updates);
        if (targetEmail) {
          query = query.eq("email", targetEmail.trim().toLowerCase());
        } else {
          query = query.eq("user_id", targetId);
        }

        const { error: updateErr } = await query;
        if (updateErr) return Response.error(res, `Failed to update user: ${updateErr.message}`);

        await logAudit(supabase, "UPDATE_USER", user.email, `Updated user ${targetEmail || targetId}`);
        return Response.success(res, updates, "User updated successfully");
      }

      default:
        return Response.error(res, `Action '${action}' not supported`, 404);
    }
  } catch (error) {
    console.error("[SupaApp Error]", error);
    return Response.error(res, `Internal Server Error: ${error.message}`, 500);
  }
};
