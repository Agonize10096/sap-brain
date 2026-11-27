// Sample data so the app isn't empty on first load.
// "Reset" in the sidebar restores it. Rename the projects to your real ones.
(() => {
  // Descriptions for the transactions and tables the samples use.
  const DICT = {
    // Transactions
    VF02: ["tcode", "Change billing document (release to accounting)"],
    VF03: ["tcode", "Display billing document"],
    VFX3: ["tcode", "Release billing documents to accounting (blocked list)"],
    VKOA: ["tcode", "Revenue account determination (SD → G/L)"],
    MIGO: ["tcode", "Goods movement (GR, GI, transfer)"],
    OBYC: ["tcode", "MM automatic account determination (BSX, WRX, GBB…)"],
    OMWB: ["tcode", "Account determination simulation for MM"],
    MM03: ["tcode", "Display material master"],
    VKM1: ["tcode", "Release credit-blocked SD documents"],
    UKM_BP: ["tcode", "FSCM credit master data (limits, exposure)"],
    UKM_CASE: ["tcode", "Documented credit decision (case)"],
    VA02: ["tcode", "Change sales order"],
    VA03: ["tcode", "Display sales order"],
    VK11: ["tcode", "Create condition record"],
    VK13: ["tcode", "Display condition record"],
    "V/08": ["tcode", "Pricing procedure maintenance"],
    OB52: ["tcode", "Open and close FI posting periods"],
    MMPV: ["tcode", "Close MM period / open next one"],
    MMRV: ["tcode", "Display MM periods, allow posting to previous period"],
    BP: ["tcode", "Business Partner maintenance"],
    MDS_PPO2: ["tcode", "Post-processing office: reprocess failed CVI sync"],
    CVI_FS_CHECK_CUSTOMIZING: ["tcode", "Check CVI customizing (BP ↔ customer/vendor)"],
    SE16N: ["tcode", "Table data browser"],
    // Tables
    VBRK: ["table", "Billing document header (RFBSK = posting status)"],
    VBRP: ["table", "Billing document item"],
    VBAK: ["table", "Sales document header (S/4: also statuses)"],
    VBAP: ["table", "Sales document item"],
    VBFA: ["table", "Sales document flow (preceding → follow-on)"],
    BKPF: ["table", "Accounting document header (AWKEY = source doc)"],
    ACDOCA: ["table", "Universal Journal line items (S/4)"],
    MBEW: ["table", "Material valuation (BKLAS = valuation class)"],
    T030: ["table", "Account determination entries (OBYC)"],
    UKMBP_CMS_SGM: ["table", "FSCM credit segment data per BP"],
    PRCD_ELEMENTS: ["table", "Pricing conditions on documents (S/4, was KONV)"],
    KONP: ["table", "Condition record items"],
    T001B: ["table", "FI posting period variants (OB52)"],
    MARV: ["table", "MM current / previous period per company code"],
    BUT000: ["table", "Business Partner general data"],
    KNA1: ["table", "Customer master general data"],
    CVI_CUST_LINK: ["table", "Link BP GUID ↔ customer number"],
  };

  const p1Problems = [
    {
      id: "s1",
      title: "Billing document not passed to accounting (account determination error)",
      modules: ["SD", "FI"],
      tcodes: ["VFX3", "VF02", "VKOA", "VF03"],
      tables: ["VBRK", "BKPF"],
      tags: ["account determination", "revenue account", "month-end"],
      problem: "Invoice saved but no accounting document. VFX3 lists the billing doc. VF02 → Release to accounting gives: \"Account determination for entry KOFI ERL ... not possible\".",
      cause: "No revenue G/L account in VKOA for the combination of chart of accounts / sales org / customer acct assignment group / material acct assignment group / account key ERL. A new material account assignment group had been created without the VKOA entry.",
      solution: "Opened the billing doc in VF02 → Environment → Account determination analysis → Revenue accounts to see which access failed.\nMaintained the missing combination in VKOA.\nTransported to QA, tested, then PRD.\nReleased the stuck documents via VFX3.\nChecked VBRK-RFBSK is now 'C' (posted).",
      notes: "VBRK-RFBSK: A = error in accounting interface, B = posting document not created, C = posted.",
      created: "2025-03-14", updated: "2025-09-02",
    },
    {
      id: "s2",
      title: "Goods receipt fails: \"Account determination for entry ... BSX not possible\"",
      modules: ["MM", "FI"],
      tcodes: ["MIGO", "OBYC", "MM03", "OMWB"],
      tables: ["MBEW", "T030"],
      tags: ["account determination", "valuation class", "goods receipt"],
      problem: "MIGO goods receipt for a PO errors with: Account determination for entry <CoA> BSX ___ <val. grouping code> <valuation class> not possible.",
      cause: "Valuation class on the material (MBEW-BKLAS) had no G/L account under transaction key BSX in OBYC.",
      solution: "Checked the valuation class on MM03 → Accounting 1.\nRan OMWB simulation (plant + material + movement type 101) to see every key needed.\nAdded the missing BSX entry in OBYC.\nUser re-posted the GR successfully.",
      notes: "If the error is WRX or GBB with an account modifier, check the movement type → modifier link too.",
      created: "2024-11-05", updated: "2025-06-18",
    },
    {
      id: "s3",
      title: "Sales order keeps getting credit block after release (FSCM)",
      modules: ["SD", "FI"],
      tcodes: ["VKM1", "UKM_BP", "UKM_CASE"],
      tables: ["VBAK", "UKMBP_CMS_SGM"],
      tags: ["credit management", "S/4HANA", "blocked order"],
      problem: "Order shows credit status 'B'. Releasing in VKM1 works, but the order is blocked again after the next change.",
      cause: "In S/4 the limit lives in FSCM (UKM_BP). The credit limit in the segment was too low, so every re-check blocked the order again.",
      solution: "UKM_BP → BP → role UKM000 → credit segment: checked limit vs. exposure.\nCredit team approved a higher limit.\nReleased the order in VKM1; it stayed released after changes.",
      notes: "S/4: VBAK-CMGST = overall credit status (was in VBUK).",
      created: "2025-01-22", updated: "2025-01-22",
    },
    {
      id: "s4",
      title: "Pricing condition PR00 not found in sales order",
      modules: ["SD"],
      tcodes: ["VA02", "VK11", "VK13", "V/08"],
      tables: ["PRCD_ELEMENTS", "KONP"],
      tags: ["pricing", "condition technique"],
      problem: "Item has no PR00 price, order is incomplete for pricing.",
      cause: "Condition record existed, but for a different distribution channel than the order.",
      solution: "Order item → Conditions → Analysis: read the access sequence result.\nCompared the failed key with the records in VK13.\nCreated the record for the correct channel in VK11.\nIn the order: Update pricing with pricing type B.",
      notes: "",
      created: "2024-08-09", updated: "2025-04-03",
    },
  ];

  const p2Problems = [
    {
      id: "s5",
      title: "Posting period not open (FI and MM)",
      modules: ["FI", "MM"],
      tcodes: ["OB52", "MMPV", "MMRV"],
      tables: ["T001B", "MARV"],
      tags: ["month-end", "period close"],
      problem: "Users got F5201 \"Posting period ... is not open\" and M7053 \"Posting only possible in periods ...\" on the 1st of the month.",
      cause: "The MMPV background job had not run, and the new FI period was not yet opened in OB52.",
      solution: "OB52: opened the new period for the account types (+, D, K, S, M).\nMMPV: closed the old MM period and opened the new one.\nRescheduled MMPV as a monthly background job.",
      notes: "Never open old periods in PRD without written OK from the FI lead.",
      created: "2024-06-30", updated: "2025-10-01",
    },
    {
      id: "s6",
      title: "BP saved but customer not created (CVI synchronization)",
      modules: ["SD", "FI"],
      tcodes: ["BP", "MDS_PPO2", "CVI_FS_CHECK_CUSTOMIZING"],
      tables: ["BUT000", "KNA1", "CVI_CUST_LINK"],
      tags: ["business partner", "S/4HANA", "master data"],
      problem: "BP saved with role FLCU01 but no customer number in KNA1.",
      cause: "BP grouping → customer account group mapping was missing for the new grouping.",
      solution: "Ran CVI_FS_CHECK_CUSTOMIZING and found the missing mapping.\nAdded the grouping → account group assignment and matched the number ranges.\nReprocessed the failed records in MDS_PPO2.\nVerified the link in CVI_CUST_LINK.",
      notes: "",
      created: "2025-05-12", updated: "2025-05-12",
    },
  ];

  const refsFor = (problems, extra = []) => {
    const codes = new Set(extra);
    for (const p of problems) for (const c of [...p.tcodes, ...p.tables]) codes.add(c);
    return [...codes].filter((c) => DICT[c]).map((c, i) => ({
      id: "r" + i + c.replace(/\W/g, ""), kind: DICT[c][0], code: c, description: DICT[c][1], notes: "",
    }));
  };

  // How-to guides: not tied to a project. The first one is also created in Google Drive on first use.
  const GUIDES = [
    {
      id: "g1",
      title: "Schedule a background job",
      modules: ["BC"],
      tcodes: ["SM36", "SM37"],
      tables: ["TBTCO"],
      tags: ["job", "batch", "background", "basis"],
      purpose: "Run a report automatically, e.g. every night or every month, without anyone starting it.",
      steps: "SM36: enter a job name and job class (C = normal priority)\nStep: enter the ABAP program and its variant (create the variant first in SE38 if needed)\nStart condition: Date/Time or Immediate; tick \"Periodic job\" and set the period if it should repeat\nSave the job\nSM37: check the job status is \"Released\" (or \"Finished\" after it ran) and read the job log",
      notes: "To run under another user (e.g. a system user), enter it in the step under \"User\".\nJob overview data is in table TBTCO.",
      code: "",
      created: "2025-02-10", updated: "2025-02-10",
    },
    {
      id: "g2",
      title: "Find out who changed a master data field",
      modules: ["SD", "MM", "FI"],
      tcodes: ["SE16N", "XD04", "MM04"],
      tables: ["CDHDR", "CDPOS"],
      tags: ["change documents", "audit", "who changed"],
      purpose: "A field on a customer, vendor or material changed and you need to know who changed it and when.",
      steps: "Easiest: use the object's own \"Display changes\" (e.g. MM04 for materials, BP → Changes for business partners)\nIf that's not enough: SE16N on CDHDR with OBJECTCLAS (e.g. MATERIAL, DEBI) and OBJECTID (the key)\nNote CHANGENR, USERNAME, UDATE\nSE16N on CDPOS with the same OBJECTCLAS, OBJECTID and CHANGENR to see the field (FNAME), old value and new value",
      notes: "Only fields with the change-document flag in their data element are logged.",
      code: "",
      created: "2025-06-03", updated: "2025-06-03",
    },
  ];

  window.SEED_DATA = {
    projects: [
      {
        id: "p1",
        name: "Project 1",
        description: "Rename me, e.g. the client or system you support",
        problems: p1Problems,
        refs: refsFor(p1Problems, ["VA03", "VBAP", "VBRP", "VBFA", "ACDOCA", "SE16N"]),
      },
      {
        id: "p2",
        name: "Project 2",
        description: "Rename me, e.g. your S/4HANA rollout",
        problems: p2Problems,
        refs: refsFor(p2Problems, ["SE16N", "ACDOCA"]),
      },
    ],
    guides: GUIDES,
  };
})();
