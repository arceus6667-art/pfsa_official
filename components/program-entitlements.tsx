import {
  accessDelivery,
  enrollmentFee,
  internshipName,
  parentOrganization,
  programEntitlements,
} from "@/lib/program-policy";

export function ProgramEntitlements({
  enrollLink = false,
}: {
  enrollLink?: boolean;
}) {
  return (
    <section
      aria-labelledby="program-entitlements-title"
      className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#101a2d]"
    >
      <p className="text-sm font-bold text-[#a47c32]">
        {enrollmentFee} enrollment · One month · Virtual
      </p>
      <h2 id="program-entitlements-title" className="mt-3 font-serif text-2xl">
        {internshipName}
      </h2>
      <p className="mt-3 leading-7">
        Learn at your own pace, including beyond the official batch end date.
        Pramaan Forensics Academy is an initiative of {parentOrganization}.
      </p>
      <ul className="my-5 grid gap-3 text-base">
        {programEntitlements.map((item) => (
          <li key={item}>✓ {item}</li>
        ))}
      </ul>
      <p className="text-sm leading-6">{accessDelivery}</p>
      <p className="mt-3 text-sm leading-6">
        Completion credentials require successful fulfillment and approval.
        External certifications follow provider policies. Community access is
        available 24/7; individual response times may vary.
      </p>
      {enrollLink && (
        <a
          className="mt-5 inline-block rounded-lg bg-[#101f3a] px-5 py-3 font-bold text-white dark:bg-[#c5a059] dark:text-[#101f3a]"
          href="/register"
        >
          View Program Details &amp; Enroll
        </a>
      )}
    </section>
  );
}
