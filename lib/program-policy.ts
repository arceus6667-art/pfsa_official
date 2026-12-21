// Public policy text is prospective. Historical candidate agreements are not rewritten.
export const policyUpdated = "29 November 2026";
export const parentOrganization = "Skill Set Go Edutech";
export const internshipName = "Digital Forensics Internship Program";
export const enrollmentFee = "INR 1,000";
export const officialSupportEmail = "admin@prammanforensics.com";
export const programEntitlements = [
  "Official Internship Offer Letter",
  "Certificate of Completion",
  "Letter of Recommendation",
  "Complimentary External Certification Links",
  "Lifetime Validity Card",
  "24/7 Community-Based Doubt-Solving Access",
  "Dedicated Internship Portal Access",
] as const;
export const flexibleCompletion =
  "A one-month virtual internship with flexible completion timelines. Candidates may complete assignments according to their individual schedules, including beyond the official batch end date. Delayed completion alone will not result in disqualification or loss of completion eligibility.";
export const accessDelivery =
  "Offer Letters and secure portal access credentials will be issued via email within 24 hours of successful payment confirmation and profile validation. A secure password change is required at first login for administrator-provisioned accounts.";
export const legacyProtection =
  "Previously agreed terms and entitlements remain applicable to legacy candidates. Existing accounts, payments, submissions, progress and issued documents are preserved. Legacy candidates who need both completion documents can use the combined INR 500 certificate purchase option, subject to completion and approval. Existing purchases and entitlements are honoured without charging again; historical partial purchases are reviewed by administrators.";
export type PolicySection = { title: string; paragraphs: readonly string[] };
export const termsSections: readonly PolicySection[] = [
  {
    title: "Academy and scope",
    paragraphs: [
      `Pramaan Forensics Academy is an initiative of ${parentOrganization}. These revised enrollment terms apply to new paid enrollments in the ${internshipName}.`,
      legacyProtection,
    ],
  },
  {
    title: "Enrollment, payments and access",
    paragraphs: [
      `The enrollment fee is ${enrollmentFee}. New applicants must complete the official Google Form registration and payment process. Payments are processed through Cashfree Payments under ${parentOrganization}. Access is provisioned by administrators after successful payment confirmation and profile validation; a redirect, screenshot or submitted reference alone does not confirm payment.`,
      accessDelivery,
      "Candidates from all countries are eligible, subject to applicable requirements and payment availability. Existing authorized candidates may continue using their supported sign-in methods; Google sign-in alone does not enroll a new candidate.",
    ],
  },
  {
    title: "Programme structure and flexible completion",
    paragraphs: [
      flexibleCompletion,
      "Candidates must complete the required assignments and submissions. Staff assessment and approval of successful fulfillment remain necessary. Flexible completion does not waive academic integrity, evidence-handling, evaluation or conduct requirements.",
    ],
  },
  {
    title: "Included benefits and completion credentials",
    paragraphs: [
      `The ${enrollmentFee} enrollment includes: ${programEntitlements.join("; ")}.`,
      "The Certificate of Completion and Letter of Recommendation are included for paid-enrollment candidates, with no additional completion-document purchase required. Completion credentials are issued only after successful fulfillment of internship requirements and approval. The Lifetime Validity Card relates to the validity of issued credentials; it does not waive completion or verification requirements.",
      "Complimentary external certification links provide access to third-party learning opportunities. External certifications remain subject to third-party provider policies, eligibility, availability, assessments and any provider charges. The academy does not control third-party issuance or recognition.",
    ],
  },
  {
    title: "Community access and acceptable use",
    paragraphs: [
      "Community access is available 24/7; individual response times may vary. This is community-based academic assistance and does not guarantee an immediate response or continuous one-to-one staff availability.",
      "Eligible paid candidates can access the General Community and their assigned internship domain channel. Authorized administrators can access community conversations for academic assistance and moderation. Messages and reports are retained for these purposes. Administrators may moderate messages or restrict abusive community accounts; community restrictions do not automatically suspend learning access.",
      "Use the portal for genuine academic participation. Do not submit false work, impersonate others, share credentials or private evidence, post abusive content, upload harmful files, or attempt unauthorized access.",
    ],
  },
  {
    title: "Refunds, employment and verification",
    paragraphs: [
      "Enrollment fees are non-refundable for voluntary withdrawal, inactivity, change of interest or non-completion, subject to applicable law. See the Refund Policy for payment errors, non-delivery and statutory rights.",
      "Internship participation does not guarantee employment or monetary compensation. A verification result confirms the academy record shown; it does not establish employment, professional licensing or third-party recognition.",
    ],
  },
  {
    title: "Policy changes and assistance",
    paragraphs: [
      `Material changes will be dated and communicated as appropriate. They do not retroactively replace previously agreed legacy terms or remove existing entitlements. Contact ${officialSupportEmail} or use portal Support for clarification.`,
    ],
  },
];
export const refundSections: readonly PolicySection[] = [
  {
    title: "Enrollment fee",
    paragraphs: [
      `New paid internship enrollment costs ${enrollmentFee}. Payments are processed through Cashfree Payments under ${parentOrganization}. Payment confirmation and profile validation are required before portal provisioning.`,
      "Enrollment fees are non-refundable for voluntary withdrawal, inactivity, change of interest or non-completion, subject to applicable law.",
    ],
  },
  {
    title: "Flexible completion",
    paragraphs: [
      flexibleCompletion,
      "Missing the official batch end date alone does not cancel eligibility or create a new completion-document fee for paid-enrollment candidates. Completion and approval requirements continue to apply.",
    ],
  },
  {
    title: "Payment errors, non-delivery and applicable law",
    paragraphs: [
      "Duplicate or incorrectly collected payments, failed transactions, administrative errors and non-delivery of an agreed service may be submitted for investigation and any correction or refund required by applicable law. No statement in this policy excludes mandatory consumer rights or remedies.",
      "An approved refund is processed through the applicable payment channel, subject to Cashfree and banking processing timelines. A refund is not approved solely on the basis of a screenshot or an unverified transaction reference.",
    ],
  },
  {
    title: "Legacy candidates and document purchases",
    paragraphs: [
      legacyProtection,
      "The revised enrollment non-refund provision does not retroactively replace a legacy candidate’s previously agreed refund terms. Completion credentials cannot be obtained by payment without meeting the applicable internship requirements.",
    ],
  },
  {
    title: "Request a payment review",
    paragraphs: [
      `Contact ${officialSupportEmail} or open a portal Support request with your registered name, email address, transaction reference and a concise explanation. Do not send passwords, full card details or payment authentication codes. Staff will reconcile the provider record and communicate the outcome.`,
    ],
  },
];
export const privacySections: readonly PolicySection[] = [
  {
    title: "Who administers the programme",
    paragraphs: [
      `Pramaan Forensics Academy is an initiative of ${parentOrganization}. For privacy questions, corrections or requests, contact ${officialSupportEmail} or use portal Support.`,
    ],
  },
  {
    title: "Information collected",
    paragraphs: [
      "We collect information needed for enrollment and programme administration, including your name, email, assigned User ID, domain, batch, profile validation and enrollment status. The official registration process uses Google Forms. Portal records include assignments, submissions and uploaded files, progress, assessments, issued-document and verification records, support messages, community messages, replies, read receipts and moderation reports.",
      "Payment records may include transaction identifiers, amount, status and reconciliation notes. Payments are processed through Cashfree Payments under Skill Set Go Edutech. Do not post passwords, payment authentication codes, full card details or private evidence in community conversations.",
    ],
  },
  {
    title: "Purpose and authorized access",
    paragraphs: [
      "Information is used to validate profiles and payments, provision access, email Offer Letters and access instructions, deliver learning resources, assess work, issue and verify credentials, provide support and maintain financial and security records. It is not sold or used for unrelated marketing without appropriate consent.",
      "Authorized administrators can access community conversations for academic assistance and moderation. Eligible paid candidates can see messages and sender names in General Community and their assigned domain channel. Administrators can review message reports and restrict abusive community access. Support requests identify the sender to authorized staff.",
    ],
  },
  {
    title: "Service providers and international participation",
    paragraphs: [
      "The portal uses Supabase for authentication, database records and private file storage; Google for enrollment forms and optional Google authentication; and email and hosting services for programme delivery. Cashfree and participating banks process payments under their own policies. Complimentary external certification links lead to independent providers with their own privacy and certification policies.",
      "Candidates from all countries may participate, subject to applicable requirements and payment availability. Service providers may process information in countries other than your own, subject to their terms and applicable safeguards.",
    ],
  },
  {
    title: "Advertising measurement",
    paragraphs: [
      "Google Ads measurement is used across public pages and the internship portal to measure advertising activity. Google may process browser, device, cookie and page-visit information under its own policies. We do not deliberately send candidate names, email addresses, User IDs, passwords, submissions, community content or document details as advertising event data. Our tag configuration omits URL query strings and fragments from the page and referring URLs it supplies to Google.",
      "You can manage advertising cookies and personalization through your browser and Google advertising settings. Browser privacy controls or content blockers may prevent measurement.",
    ],
  },
  {
    title: "Security, retention and verification",
    paragraphs: [
      "Portal permissions restrict records by account role and community domain. Private uploads use restricted storage and time-limited download links. Password changes are required at first login for administrator-provisioned accounts; passwords must not be shared in community or support messages.",
      "We retain information as needed for programme administration, support and moderation, credential verification, financial reconciliation, dispute handling and applicable legal obligations. Published credential-verification results show only the approved verification record. Requests to delete information may be limited by required retention or legitimate verification needs.",
    ],
  },
  {
    title: "Your choices and existing records",
    paragraphs: [
      `You may request access, correction or deletion of your personal information by contacting ${officialSupportEmail}. We may need to validate your identity before acting. Applicable law and required retention may affect the request.`,
      "These updates do not reset existing accounts or erase historical candidate, payment, progress or certificate records. Previously agreed legacy programme entitlements are preserved.",
    ],
  },
];
export const programFaqs = [
  [
    "What is the internship format and fee?",
    `The ${internshipName} is a one-month virtual internship with flexible completion timelines. New enrollment costs ${enrollmentFee}. Pramaan Forensics Academy is an initiative of ${parentOrganization}.`,
  ],
  [
    "How do I enroll?",
    "Select Register or View Program Details & Enroll to read the updated enrollment notice and open the official Google Form. Complete registration and the payment process. Administrators confirm payment and validate your profile before provisioning access. Public account creation and Google sign-in do not grant a new internship account.",
  ],
  [
    "What is included?",
    programEntitlements.join("; ") +
      ". Completion credentials require successful fulfillment of internship requirements and approval.",
  ],
  ["When will I receive my Offer Letter and access?", accessDelivery],
  ["Can I complete the internship after the batch ends?", flexibleCompletion],
  [
    "Do paid candidates pay again for completion documents?",
    `No. The Certificate of Completion and Letter of Recommendation are included in the ${enrollmentFee} enrollment fee. Issuance requires successful completion and approval; documents can then be accessed through the portal and the registered email delivery process.`,
  ],
  ["What changes for existing candidates?", legacyProtection],
  [
    "How are payments confirmed?",
    `Payments are processed through Cashfree Payments under ${parentOrganization}. Staff reconcile verified Cashfree records. Redirects, screenshots or candidate-submitted payment references alone never approve a payment.`,
  ],
  [
    "Is the enrollment fee refundable?",
    "Enrollment fees are non-refundable for voluntary withdrawal, inactivity, change of interest or non-completion, subject to applicable law. Payment errors, duplicate charges or non-delivery can be submitted for review under the Refund Policy. Legacy refund agreements remain applicable.",
  ],
  [
    "How does community doubt-solving work?",
    "Community access is available 24/7; individual response times may vary. Eligible paid candidates access General Community and their assigned domain channel. Authorized administrators can read conversations for academic assistance and moderation.",
  ],
  [
    "Are external certifications guaranteed?",
    "No. Complimentary links are provided, while external certifications remain subject to third-party provider policies, eligibility, availability, assessments and any provider charges.",
  ],
  [
    "Can candidates outside India apply?",
    "Candidates from all countries are eligible, subject to applicable requirements and payment availability.",
  ],
  [
    "Does participation guarantee a job or payment?",
    "Internship participation does not guarantee employment or monetary compensation.",
  ],
  [
    "How do I sign in, verify credentials or get help?",
    `Existing authorized candidates can continue with their supported Google, User ID/password or email sign-in methods. Verify issued credentials on the Verify page. Use portal Support or ${officialSupportEmail} for assistance.`,
  ],
] as const;

