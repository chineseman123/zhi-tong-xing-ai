import { cardMeta, contactLine, educationLine, groupCards, skillLines } from '../../utils/resume';

/** 校招/社招的简历板块顺序 */
const STAGE_ORDER = {
  campus: ['education', 'internship', 'project', 'campus', 'skills'],
  experienced: ['work', 'project', 'internship', 'skills', 'education'],
};

function CoachResume({ profile = {}, cards = [] }) {
  const contact = contactLine(profile);
  const edu = educationLine(profile);
  const skills = skillLines(profile);
  const educations = (Array.isArray(profile.educations) ? profile.educations : []).filter(
    (e) => e.school || e.major || e.degree,
  );
  const stage = profile.stage === 'experienced' ? 'experienced' : 'campus';
  const groups = Object.fromEntries(groupCards(cards).map((g) => [g.value, g]));

  const renderEducation = (
    <section key="education">
      <h4>教育背景</h4>
      {educations.length > 0
        ? educations.map((e, i) => {
            const period = [e.start, e.end].filter(Boolean).join(' - ');
            const line = [e.school, e.major, e.degree, period].filter(Boolean).join(' ｜ ');
            return (
              <div className="resume-entry" key={i}>
                {line && <p className="resume-row-title">{line}</p>}
                {e.gpa && <p>成绩：{e.gpa}</p>}
                {e.courses && <p>相关课程：{e.courses}</p>}
                {e.honors && <p>荣誉奖项：{e.honors}</p>}
              </div>
            );
          })
        : (
          <>
            {edu && <p className="resume-row-title">{edu}</p>}
            {profile.gpa && <p>成绩：{profile.gpa}</p>}
            {profile.courses && <p>相关课程：{profile.courses}</p>}
            {profile.honors && <p>荣誉奖项：{profile.honors}</p>}
          </>
        )}
    </section>
  );

  const renderSkills = skills.length > 0 && (
    <section key="skills">
      <h4>技能证书</h4>
      <ul>{skills.map((s, i) => <li key={i}>{s}</li>)}</ul>
    </section>
  );

  const hasEdu = educations.length > 0 || edu || profile.gpa || profile.courses || profile.honors;

  return (
    <>
      <header className="resume-doc-head">
        <h2>{profile.name || '你的名字'}</h2>
        {contact && <p className="resume-contact">{contact}</p>}
        {profile.targetRole && <p className="resume-target">求职意向 · {profile.targetRole}</p>}
      </header>

      {STAGE_ORDER[stage].map((key) => {
        if (key === 'education') return hasEdu ? renderEducation : null;
        if (key === 'skills') return renderSkills;
        const group = groups[key];
        if (!group) return null;
        return (
          <section key={key}>
            <h4>{group.label}</h4>
            {group.cards.map((card) => (
              <div className="resume-entry" key={card.id} data-card-id={card.id}>
                <div className="resume-entry-head">
                  <strong>{card.title}</strong>
                  {card.time && <span>{card.time}</span>}
                </div>
                {cardMeta(card) && <div className="resume-entry-meta">{cardMeta(card)}</div>}
                <ul>
                  {(card.content || []).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}

function LegacyResume({ resume }) {
  return (
    <>
      <header className="resume-doc-head">
        <h2>{resume.name || '求职者'}</h2>
        {resume.targetRole && <p className="resume-target">求职意向 · {resume.targetRole}</p>}
      </header>
      {resume.summary && <p>{resume.summary}</p>}
      {resume.education && (
        <section>
          <h4>教育背景</h4>
          <p>{resume.education}</p>
        </section>
      )}
      {resume.experience?.length > 0 && (
        <section>
          <h4>经历</h4>
          {resume.experience.map((ex, i) => (
            <div className="resume-entry" key={i}>
              <div className="resume-entry-head">
                <strong>{[ex.company, ex.title].filter(Boolean).join(' · ')}</strong>
                {ex.period && <span>{ex.period}</span>}
              </div>
              <ul>{(ex.bullets || []).map((b, j) => <li key={j}>{b}</li>)}</ul>
            </div>
          ))}
        </section>
      )}
      {resume.projects?.length > 0 && (
        <section>
          <h4>项目经历</h4>
          {resume.projects.map((p, i) => (
            <div className="resume-entry" key={i}>
              <strong>{p.name}</strong>
              <ul>{(p.bullets || []).map((b, j) => <li key={j}>{b}</li>)}</ul>
            </div>
          ))}
        </section>
      )}
      {Array.isArray(resume.skills) && resume.skills.length > 0 && (
        <section>
          <h4>技能</h4>
          <p>{resume.skills.join('、')}</p>
        </section>
      )}
    </>
  );
}

export default function ResumeDoc({ resume }) {
  if (!resume) return null;
  return (
    <article className="resume-doc" data-print-section="resume">
      {resume.kind === 'coach-v1' ? <CoachResume profile={resume.profile} cards={resume.cards} /> : <LegacyResume resume={resume} />}
    </article>
  );
}
