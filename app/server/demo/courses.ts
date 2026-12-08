import { builtInIcon } from "../../config/course-icon";
import { type Course, courseSchema } from "../../config/course-model";

/**
 * Six made-up courses on everyday workplace subjects, written for demonstration sites in the course design of the
 * course view (decision 0022): each has its own icon, a lead under every page title, callouts, steps, worked
 * examples and quick questions, and some have a knowledge check and a final exam drawn from a question bank.
 * No real organisation. Used by the nightly reset of a demonstration site and `npm run demo:courses` (app/server/demo/examples.server.ts).
 */

type Q = { topic: string; text: string } & (
  | { format: "truefalse"; answer: boolean }
  | { format: "single"; options: [text: string, correct: boolean][] }
);

export type DemoCourse = {
  key: string;
  doc: (banks: { bankId: string }) => Course;
  /** The bank the course's check and exam draw from, if it has one. */
  bank?: { title: string; questions: Q[] };
  /** Topics its exam covers, for made-up results. */
  examTopics?: string[];
};

// Small builders, so each course reads as its words. Every id is at least six characters, as the model asks.
let n = 0;
const nid = (p: string) => `${p}-${String(++n).padStart(3, "0")}`;
const H = (p: string, text: string) => ({ id: nid(p), type: "heading" as const, text });
const T = (p: string, text: string) => ({ id: nid(p), type: "text" as const, text });
const C = (p: string, tone: "note" | "key" | "fault", title: string, text: string) => ({
  id: nid(p),
  type: "callout" as const,
  tone,
  title,
  text,
});
const S = (p: string, steps: [string, string][]) => ({
  id: nid(p),
  type: "steps" as const,
  steps: steps.map(([title, text]) => ({ id: nid(p), title, text })),
});
const E = (p: string, title: string, steps: [string, boolean][], outcome: string) => ({
  id: nid(p),
  type: "example" as const,
  title,
  steps: steps.map(([text, key]) => ({ id: nid(p), text, key })),
  outcome,
});
const QB = (p: string, text: string, options: [string, boolean, string][]) => ({
  id: nid(p),
  type: "question" as const,
  text,
  options: options.map(([t, correct, feedback]) => ({ id: nid(p), text: t, correct, feedback })),
});
type PageBlock = ReturnType<typeof H | typeof T | typeof C | typeof S | typeof E | typeof QB>;

function page(
  id: string,
  title: string,
  lead: string,
  blocks: PageBlock[],
  topics: string[] = [],
  covers: number[] = [],
) {
  return {
    id,
    kind: "page" as const,
    title,
    required: true,
    doneWhen: "end" as const,
    lead,
    blocks,
    topics,
    covers,
  };
}

function check(id: string, bankId: string, topic: string, intro: string) {
  return {
    id,
    kind: "check" as const,
    title: "Check what you know",
    required: false,
    intro,
    mode: "draw" as const,
    questionIds: [],
    bankId,
    topic,
    drawCount: 3,
  };
}

function exam(bankId: string, topics: string[]) {
  return {
    id: "final-exam",
    kind: "exam" as const,
    title: "Final exam",
    required: true,
    intro: `Questions drawn from ${topics.length} topics. You need 70% to pass, and you have three attempts.`,
    plan: topics.map((topic, i) => ({ id: `plan-${i + 1}-row`, bankId, topic, count: 3 })),
    passMark: 70,
    passMarkNote: "",
    attempts: 3,
    waitHours: 0,
    timeLimitMinutes: 20,
    navigation: "free" as const,
    shuffleQuestions: true,
    feedback: "topics" as const,
    answersWhen: "final" as const,
    retakeModules: [],
    integrity: {
      restAfter: 150,
      record: true,
      fullScreen: false,
      blockPaste: false,
      sharedWrong: true,
      fastSeconds: 5,
      jumpPoints: 40,
      leftTimes: 5,
    },
  };
}

function shell(input: {
  title: string;
  shortName: string;
  short: string;
  why: string;
  outcomes: string[];
  category: string;
  minutes: number;
  cpd: number;
  icon: [string, string];
  audience: string;
  modules: Course["modules"];
}): Course {
  const doc = {
    details: {
      title: input.title,
      shortDescription: input.short,
      description: input.short,
      outcomes: input.outcomes,
      category: input.category,
      tags: [],
      code: "",
      durationMinutes: input.minutes,
      level: "introductory",
      cpdHours: input.cpd,
      imageKey: "",
      imageAlt: "",
      icon: builtInIcon(...input.icon),
      cover: null,
      shortName: input.shortName,
      audience: input.audience,
      prerequisites: "None",
      why: input.why,
    },
    access: {
      visibility: "everyone",
      groupIds: [],
      rule: { conditions: [], message: "" },
      selfEnrol: true,
      canLeave: false,
    },
    rules: {
      order: "any",
      completion: "required",
      dueKind: "days",
      dueDays: 30,
      dueDate: "",
      accessDays: null,
      certificate: "standard",
      newVersion: "stay",
    },
    modules: input.modules,
  };
  // Checked against the course model, so a demo course is always one the site would accept.
  return courseSchema.parse(doc);
}

const part = (id: string, title: string, intro: string, items: Course["modules"][number]["items"]) => ({
  id,
  title,
  intro,
  opens: "straight" as const,
  opensOn: "",
  items,
});

export const DEMO_COURSES: DemoCourse[] = [
  {
    key: "service",
    bank: {
      title: "Customer service questions",
      questions: [
        {
          topic: "Listening",
          format: "truefalse",
          text: "Repeating a customer's problem back to them in your own words shows you have understood it.",
          answer: true,
        },
        {
          topic: "Listening",
          format: "single",
          text: "A customer is explaining a problem at length. What helps most?",
          options: [
            ["Letting them finish, then summarising", true],
            ["Interrupting with the answer as soon as you know it", false],
            ["Asking them to email instead", false],
          ],
        },
        {
          topic: "Listening",
          format: "truefalse",
          text: "Taking notes while a customer talks is rude and should be avoided.",
          answer: false,
        },
        {
          topic: "Difficult conversations",
          format: "single",
          text: "A customer is shouting. What do you do first?",
          options: [
            ["Stay calm and acknowledge that they are upset", true],
            ["Raise your voice so they can hear you", false],
            ["Put them on hold until they calm down", false],
          ],
        },
        {
          topic: "Difficult conversations",
          format: "truefalse",
          text: "It is fine to promise a refund you are not allowed to give, if it calms the customer.",
          answer: false,
        },
        {
          topic: "Difficult conversations",
          format: "truefalse",
          text: "Telling a customer what you can do is more helpful than listing what you cannot.",
          answer: true,
        },
      ],
    },
    doc: ({ bankId }) =>
      shell({
        title: "Customer Service Essentials",
        shortName: "Customer service",
        short: "Listen well, put things right and leave every customer clear about what happens next.",
        why: "Most customers who leave do so because of how they were treated, not because of the product.",
        outcomes: [
          "Listen so customers feel understood",
          "Handle a complaint calmly",
          "Agree clear next steps",
        ],
        category: "Working with people",
        minutes: 35,
        cpd: 1,
        icon: ["headset", "teal"],
        audience: "Anyone who deals with customers",
        modules: [
          part(
            "cs-part-one",
            "Listening first",
            "What good service sounds like, and why it starts with listening.",
            [
              page(
                "cs-page-listen",
                "Listen before you answer",
                "Customers judge you first on whether you heard them. Answer too soon and you may solve the wrong problem.",
                [
                  T(
                    "cs",
                    "Most complaints get worse when the customer feels nobody is listening. Let them finish, then show what you heard.",
                  ),
                  S("cs", [
                    ["Let them finish", "Do not interrupt, even if you think you know the answer."],
                    [
                      "Summarise",
                      'Put the problem back in your own words: "So the parcel arrived damaged and you need it by Friday."',
                    ],
                    ["Check", "Ask whether you have it right before you suggest anything."],
                  ]),
                  C(
                    "cs",
                    "key",
                    "One question at a time.",
                    "Several questions at once feel like an interrogation. Ask one, then listen to the answer.",
                  ),
                  QB("cs", "A customer starts explaining a long problem. What do you do?", [
                    [
                      "Let them finish, then summarise what they said",
                      true,
                      "Right. They feel heard, and you know you are solving the right problem.",
                    ],
                    [
                      "Interrupt with the answer as soon as you know it",
                      false,
                      "You might be right, but they will not feel heard, and you may have missed something.",
                    ],
                  ]),
                ],
                ["Listening"],
                [0],
              ),
              page(
                "cs-page-words",
                "Words that help",
                "Small changes in wording change how a conversation feels. Say what you can do, not what you can't.",
                [
                  H("cs", "Say what you can do"),
                  T(
                    "cs",
                    '"I can\'t do that until Monday" and "I can sort that out for you on Monday" give the same news. The second sounds like help.',
                  ),
                  C(
                    "cs",
                    "note",
                    "Use their name.",
                    "Using the customer's name once or twice makes the conversation personal. More than that can feel forced.",
                  ),
                  E(
                    "cs",
                    "Turning a no into a next step",
                    [
                      ["A customer asks for a delivery tomorrow, which is not possible.", false],
                      ["The adviser says what is possible: delivery on Thursday morning.", true],
                      ["She offers to text the customer when the van leaves.", false],
                    ],
                    "The customer accepted Thursday and thanked her for the text.",
                  ),
                ],
                ["Listening"],
                [0],
              ),
              check(
                "cs-check-one",
                bankId,
                "Listening",
                "Three quick questions on listening. They never count.",
              ),
            ],
          ),
          part(
            "cs-part-two",
            "When things go wrong",
            "Complaints, upset customers and putting things right.",
            [
              page(
                "cs-page-upset",
                "Handling an upset customer",
                "An angry customer is usually a worried one. Stay calm, acknowledge the feeling and move to what you can do.",
                [
                  S("cs", [
                    ["Stay calm", "Keep your voice steady and slow. It helps them slow down too."],
                    [
                      "Acknowledge",
                      '"I can hear this has been really frustrating." You are not admitting fault, you are recognising how they feel.',
                    ],
                    ["Act", "Say what you will do now, and when they will hear from you."],
                  ]),
                  C(
                    "cs",
                    "fault",
                    "Never promise what you can't deliver.",
                    "A promise that is broken turns one complaint into two. If you are not sure, say you will find out and when.",
                  ),
                  QB("cs", "A customer is shouting about a late order. What comes first?", [
                    ["Acknowledge that they are upset", true, "Yes. People calm down once they feel heard."],
                    [
                      "Explain the company's delivery policy",
                      false,
                      "The policy may be right, but it will not land until they feel heard.",
                    ],
                  ]),
                ],
                ["Difficult conversations"],
                [1],
              ),
              page(
                "cs-page-next",
                "Agreeing what happens next",
                "End every conversation with a clear next step: who does what, and by when.",
                [
                  T(
                    "cs",
                    "Customers forgive problems more easily than uncertainty. Before you finish, agree the next step and write it on the record.",
                  ),
                  C(
                    "cs",
                    "key",
                    "Who, what, when.",
                    '"I will call you by 4pm tomorrow with the new delivery date."',
                  ),
                  T(
                    "cs",
                    "If you hand the case to a colleague, tell the customer who it is and make sure your notes mean they don't have to explain it all again.",
                  ),
                ],
                ["Difficult conversations"],
                [2],
              ),
            ],
          ),
        ],
      }),
  },
  {
    key: "cyber",
    examTopics: ["Phishing", "Passwords", "Reporting"],
    bank: {
      title: "Cyber security questions",
      questions: [
        {
          topic: "Phishing",
          format: "truefalse",
          text: "An email that creates urgency and asks you to click a link is a common sign of phishing.",
          answer: true,
        },
        {
          topic: "Phishing",
          format: "single",
          text: 'An email from "IT" asks you to confirm your password on a website. What do you do?',
          options: [
            ["Report it and do not click the link", true],
            ["Click the link and check whether it looks real", false],
            ["Reply asking whether it is genuine", false],
          ],
        },
        {
          topic: "Phishing",
          format: "truefalse",
          text: "If an email shows the company logo, it must be genuine.",
          answer: false,
        },
        {
          topic: "Passwords",
          format: "truefalse",
          text: "A long passphrase of three random words is stronger than a short password with symbols.",
          answer: true,
        },
        {
          topic: "Passwords",
          format: "single",
          text: "Where is the safest place to keep your work passwords?",
          options: [
            ["In the password manager the company provides", true],
            ["On a note under the keyboard", false],
            ["In a document on your desktop", false],
          ],
        },
        {
          topic: "Passwords",
          format: "truefalse",
          text: "Using the same password for work and personal accounts is fine if it is strong.",
          answer: false,
        },
        {
          topic: "Reporting",
          format: "truefalse",
          text: "If you clicked a suspicious link, you should report it straight away, even if nothing seemed to happen.",
          answer: true,
        },
        {
          topic: "Reporting",
          format: "single",
          text: "You think you have sent a customer's details to the wrong person. What now?",
          options: [
            ["Report it to the security team at once", true],
            ["Wait to see whether anyone complains", false],
            ["Delete the sent email and say nothing", false],
          ],
        },
        {
          topic: "Reporting",
          format: "truefalse",
          text: "People who report their own mistakes quickly are usually disciplined for it.",
          answer: false,
        },
      ],
    },
    doc: ({ bankId }) =>
      shell({
        title: "Cyber Security Basics",
        shortName: "Cyber security",
        short: "Spot phishing, look after your passwords and report anything odd without delay.",
        why: "Most attacks start with one person clicking one link. You are the first line of defence.",
        outcomes: ["Recognise a phishing email", "Keep passwords safe", "Report a problem quickly"],
        category: "Information and data",
        minutes: 40,
        cpd: 1,
        icon: ["screen-lock", "purple"],
        audience: "Everyone who uses a computer at work",
        modules: [
          part("cy-part-one", "Phishing", "How attackers try to trick you, and how to spot them.", [
            page(
              "cy-page-signs",
              "Signs of a phishing email",
              "Phishing emails pretend to be someone you trust. Most give themselves away if you know where to look.",
              [
                S("cy", [
                  ["Urgency", '"Your account will close in 24 hours." Pressure stops you thinking.'],
                  [
                    "A link or attachment you didn't expect",
                    "Hover over a link to see where it really goes before you click.",
                  ],
                  [
                    "A request for a password or payment",
                    "Real IT teams and banks never ask for your password by email.",
                  ],
                ]),
                C(
                  "cy",
                  "key",
                  "Not sure? Don't click.",
                  "Report the email instead. It costs nothing, and the security team would rather check ten real emails than miss one fake.",
                ),
                QB(
                  "cy",
                  "An email says your mailbox is full and asks you to log in to a link to fix it. It shows the company logo.",
                  [
                    [
                      "Report it without clicking",
                      true,
                      "Right. A logo is easy to copy; the request for your log-in is the giveaway.",
                    ],
                    [
                      "Click, since it has the company logo",
                      false,
                      "Logos are easy to copy. The request to log in through a link is the warning sign.",
                    ],
                  ],
                ),
              ],
              ["Phishing"],
              [0],
            ),
            page(
              "cy-page-example",
              "A phishing email, step by step",
              "A walk through a real-looking fake, and the moment it could have been stopped.",
              [
                E(
                  "cy",
                  "The invoice that wasn't",
                  [
                    ["An email arrives from a supplier's name, with an invoice attached.", false],
                    ["The address is one letter different from the supplier's real one.", true],
                    ['The attachment asks to "enable content" to view it.', true],
                    ["The finance assistant reports it instead of opening it.", false],
                  ],
                  "The security team blocked the sender. Three other people had received the same email.",
                ),
                C(
                  "cy",
                  "note",
                  "Check the address, not the name.",
                  "The name shown can say anything. The address after it is harder to fake.",
                ),
              ],
              ["Phishing"],
              [0],
            ),
            check("cy-check-one", bankId, "Phishing", "Three quick questions on phishing. They never count."),
          ]),
          part(
            "cy-part-two",
            "Passwords and reporting",
            "Keeping accounts safe, and what to do when something goes wrong.",
            [
              page(
                "cy-page-passwords",
                "Strong passwords you can remember",
                "Length beats complexity. Three random words make a password that is both strong and memorable.",
                [
                  T(
                    "cy",
                    'A password like "coffee-lantern-orbit" is far harder to guess than "P@ssw0rd1", and easier to remember.',
                  ),
                  S("cy", [
                    ["Use a passphrase", "Three or more random words."],
                    ["One password per account", "If one leaks, the others stay safe."],
                    ["Use the password manager", "It remembers them so you don't have to."],
                    [
                      "Turn on two-step sign-in",
                      "A code on your phone stops most attacks even if a password leaks.",
                    ],
                  ]),
                  C(
                    "cy",
                    "fault",
                    "Never share a password.",
                    "Not with IT, not with your manager. Nobody who genuinely needs access will ask for yours.",
                  ),
                ],
                ["Passwords"],
                [1],
              ),
              page(
                "cy-page-report",
                "Report it quickly",
                "The first hour matters most. Report anything odd straight away, even if you think it was your fault.",
                [
                  T(
                    "cy",
                    "Clicked a link you shouldn't have? Sent something to the wrong person? Lost a laptop? Tell the security team now. Speed limits the damage.",
                  ),
                  C(
                    "cy",
                    "key",
                    "You won't be in trouble for reporting.",
                    "People who report quickly help stop attacks. Hiding a mistake is what causes real harm.",
                  ),
                  QB("cy", "You clicked a link in an odd email but nothing seemed to happen. What now?", [
                    [
                      "Report it straight away",
                      true,
                      "Yes. Some attacks work silently; the team can check your computer.",
                    ],
                    [
                      "Nothing, since nothing happened",
                      false,
                      "Some attacks leave no visible sign. Report it so it can be checked.",
                    ],
                  ]),
                ],
                ["Reporting"],
                [2],
              ),
              exam(bankId, ["Phishing", "Passwords", "Reporting"]),
            ],
          ),
        ],
      }),
  },
  {
    key: "wellbeing",
    doc: () =>
      shell({
        title: "Mental Health Awareness",
        shortName: "Mental health",
        short:
          "Notice when someone is struggling, start a supportive conversation and know where to point them.",
        why: "One in four people will have a mental health problem this year. Most will keep working through it.",
        outcomes: [
          "Recognise common signs of stress",
          "Start a supportive conversation",
          "Know where to find help",
        ],
        category: "Health and wellbeing",
        minutes: 30,
        cpd: 0.5,
        icon: ["heart", "pink"],
        audience: "Everyone, especially people who manage others",
        modules: [
          part("mh-part-one", "Noticing", "What struggling can look like at work.", [
            page(
              "mh-page-signs",
              "Signs someone may be struggling",
              "Changes matter more than any single sign. You are noticing, not diagnosing.",
              [
                S("mh", [
                  ["Changes in mood", "More irritable, tearful or withdrawn than usual."],
                  ["Changes in work", "Missed deadlines, mistakes, or working very long hours."],
                  ["Changes in habits", "Arriving late, skipping breaks, or no longer joining in."],
                ]),
                C(
                  "mh",
                  "note",
                  "You don't need to be an expert.",
                  "Your part is to notice and ask. Trained people do the rest.",
                ),
              ],
              [],
              [0],
            ),
            page(
              "mh-page-stress",
              "Stress and pressure",
              "Some pressure helps us perform. Stress is what happens when the pressure lasts longer than we can cope with.",
              [
                T(
                  "mh",
                  "Stress shows up in the body as well as the mind: poor sleep, headaches and tiredness are common. Spotting it early makes it easier to deal with.",
                ),
                C(
                  "mh",
                  "key",
                  "Look after the basics.",
                  "Sleep, movement, food and time with other people protect against stress more than anything else.",
                ),
              ],
              [],
              [0],
            ),
          ]),
          part("mh-part-two", "Talking and helping", "Starting the conversation, and what to do next.", [
            page(
              "mh-page-talk",
              "Starting the conversation",
              "Choose a private moment, ask openly and listen more than you speak.",
              [
                E(
                  "mh",
                  "A check-in that worked",
                  [
                    ["A team leader notices a colleague has been quiet and is staying late.", false],
                    ['She asks over a coffee, away from the desk: "How are things, really?"', true],
                    ["She listens without trying to fix anything.", true],
                    ["She mentions the support line and offers to check in again next week.", false],
                  ],
                  "The colleague called the support line that afternoon and later said the coffee made the difference.",
                ),
                QB("mh", "A colleague says they are fine, but you are still worried. What now?", [
                  [
                    "Ask again, gently, and let them know you are there",
                    true,
                    'Yes. People often say "fine" the first time. Asking twice shows you mean it.',
                  ],
                  [
                    "Take them at their word and drop it",
                    false,
                    'Many people say "fine" out of habit. A second, gentle question often opens the door.',
                  ],
                ]),
              ],
              [],
              [1],
            ),
            page(
              "mh-page-help",
              "Where to find help",
              "Know the support your organisation offers, and when to call for urgent help.",
              [
                T(
                  "mh",
                  "Most organisations offer a confidential support line, and many have trained mental health first aiders. Find out who yours are before you need them.",
                ),
                C(
                  "mh",
                  "fault",
                  "If someone is in immediate danger, call 999.",
                  "Stay with them if it is safe to, and do not promise to keep it secret.",
                ),
              ],
              [],
              [2],
            ),
          ]),
        ],
      }),
  },
  {
    key: "food",
    examTopics: ["Personal hygiene", "Temperature", "Cross-contamination"],
    bank: {
      title: "Food hygiene questions",
      questions: [
        {
          topic: "Personal hygiene",
          format: "truefalse",
          text: "You should wash your hands after handling raw meat, even if you are wearing gloves.",
          answer: true,
        },
        {
          topic: "Personal hygiene",
          format: "single",
          text: "You have had sickness and diarrhoea. When can you go back to handling food?",
          options: [
            ["48 hours after the symptoms stop", true],
            ["As soon as you feel better", false],
            ["The next day, if you wear gloves", false],
          ],
        },
        {
          topic: "Personal hygiene",
          format: "truefalse",
          text: "A cut on your hand can be left uncovered if it is small.",
          answer: false,
        },
        {
          topic: "Temperature",
          format: "single",
          text: "What temperature should a fridge be kept at?",
          options: [
            ["5°C or below", true],
            ["10°C or below", false],
            ["Room temperature, if the door stays shut", false],
          ],
        },
        {
          topic: "Temperature",
          format: "truefalse",
          text: "Hot food should be cooled and put in the fridge within 90 minutes.",
          answer: true,
        },
        {
          topic: "Temperature",
          format: "truefalse",
          text: "Reheated food only needs to be warm, not hot, all the way through.",
          answer: false,
        },
        {
          topic: "Cross-contamination",
          format: "truefalse",
          text: "Raw meat should be stored below ready-to-eat food in the fridge.",
          answer: true,
        },
        {
          topic: "Cross-contamination",
          format: "single",
          text: "Which chopping board should you use for salad after cutting raw chicken?",
          options: [
            ["A separate, clean board kept for ready-to-eat food", true],
            ["The same board, wiped with a cloth", false],
            ["The same board, turned over", false],
          ],
        },
        {
          topic: "Cross-contamination",
          format: "truefalse",
          text: "One cloth can be used for every surface in the kitchen during a shift.",
          answer: false,
        },
      ],
    },
    doc: ({ bankId }) =>
      shell({
        title: "Food Hygiene Basics",
        shortName: "Food hygiene",
        short:
          "Keep food safe from delivery to plate: hygiene, temperatures and stopping cross-contamination.",
        why: "Food poisoning is preventable. A few habits, kept every time, protect every customer.",
        outcomes: [
          "Keep good personal hygiene",
          "Store and cook food at safe temperatures",
          "Prevent cross-contamination",
        ],
        category: "Health and safety",
        minutes: 45,
        cpd: 1.5,
        icon: ["cutlery", "green"],
        audience: "Anyone who prepares or serves food",
        modules: [
          part("fh-part-one", "You and the kitchen", "Personal hygiene, and why it comes first.", [
            page(
              "fh-page-hands",
              "Handwashing and personal hygiene",
              "Clean hands stop more food poisoning than anything else in the kitchen.",
              [
                S("fh", [
                  ["Before starting work", "And every time you come back into the kitchen."],
                  ["After raw food", "Raw meat, poultry, eggs and unwashed vegetables."],
                  ["After the toilet, bins or cleaning", "And after touching your face or phone."],
                ]),
                C(
                  "fh",
                  "fault",
                  "Ill? Stay out of the kitchen.",
                  "After sickness or diarrhoea, wait 48 hours after the symptoms stop before handling food.",
                ),
                QB(
                  "fh",
                  "You are wearing gloves and have just handled raw chicken. Do you need to wash your hands?",
                  [
                    [
                      "Yes: change gloves and wash your hands",
                      true,
                      "Right. Gloves pick up bacteria just like hands do.",
                    ],
                    [
                      "No, the gloves protected them",
                      false,
                      "Gloves can tear and carry bacteria. Change them and wash your hands.",
                    ],
                  ],
                ),
              ],
              ["Personal hygiene"],
              [0],
            ),
            page(
              "fh-page-temps",
              "Safe temperatures",
              "Bacteria grow fastest between 8°C and 63°C. Keep cold food cold and hot food hot.",
              [
                S("fh", [
                  ["Fridges at 5°C or below", "Check and record the temperature every day."],
                  ["Cook to 75°C in the middle", "Use a clean probe in the thickest part."],
                  ["Hold hot food at 63°C or above", "Or serve it within two hours."],
                  ["Cool within 90 minutes", "Then put it in the fridge."],
                ]),
                C("fh", "key", "If in doubt, probe it.", "Looks can deceive. A thermometer can't."),
              ],
              ["Temperature"],
              [1],
            ),
            check(
              "fh-check-one",
              bankId,
              "Personal hygiene",
              "Three quick questions on hygiene. They never count.",
            ),
          ]),
          part(
            "fh-part-two",
            "Keeping food apart",
            "Stopping bacteria moving from raw food to ready-to-eat food.",
            [
              page(
                "fh-page-cross",
                "Cross-contamination",
                "Raw and ready-to-eat food must never meet: in the fridge, on the board or on a cloth.",
                [
                  T(
                    "fh",
                    "Bacteria from raw meat can reach a salad through a knife, a board, a cloth or a hand. Keeping them apart breaks the chain.",
                  ),
                  S("fh", [
                    ["Store raw food below ready-to-eat food", "So nothing can drip on to it."],
                    ["Separate boards and knives", "Colour-coded if your kitchen uses them."],
                    ["Clean as you go", "With a fresh cloth or disposable paper for raw-food areas."],
                  ]),
                ],
                ["Cross-contamination"],
                [2],
              ),
              page(
                "fh-page-example",
                "What went wrong at the barbecue",
                "A worked example of how cross-contamination happens, and where it could have been stopped.",
                [
                  E(
                    "fh",
                    "The burger tongs",
                    [
                      ["Raw burgers are put on the grill with tongs.", false],
                      ["The same tongs are used to serve the cooked burgers.", true],
                      ["Several guests fall ill the next day.", false],
                    ],
                    "Using a second, clean pair of tongs for cooked food would have prevented it.",
                  ),
                  QB("fh", "Where should raw chicken go in the fridge?", [
                    [
                      "On the bottom shelf, below everything else",
                      true,
                      "Yes, so it can't drip on to food that won't be cooked.",
                    ],
                    [
                      "On the top shelf, where it is coldest",
                      false,
                      "It might drip on to ready-to-eat food below. Raw food goes at the bottom.",
                    ],
                  ]),
                ],
                ["Cross-contamination"],
                [2],
              ),
              exam(bankId, ["Personal hygiene", "Temperature", "Cross-contamination"]),
            ],
          ),
        ],
      }),
  },
  {
    key: "communication",
    bank: {
      title: "Communication questions",
      questions: [
        {
          topic: "Writing clearly",
          format: "truefalse",
          text: "Putting the main point in the first sentence of an email helps busy readers.",
          answer: true,
        },
        {
          topic: "Writing clearly",
          format: "single",
          text: "Which subject line is most useful?",
          options: [
            ["Decision needed by Friday: new rota", true],
            ["Quick question", false],
            ["Following up", false],
          ],
        },
        {
          topic: "Writing clearly",
          format: "truefalse",
          text: "Longer words make writing sound more professional and so are better.",
          answer: false,
        },
        {
          topic: "Meetings",
          format: "truefalse",
          text: "Every meeting should end with agreed actions, owners and dates.",
          answer: true,
        },
        {
          topic: "Meetings",
          format: "single",
          text: "When is a meeting the right choice?",
          options: [
            ["When a decision needs discussion", true],
            ["To share an update people could read", false],
            ["Every week, whether or not there is anything to discuss", false],
          ],
        },
        {
          topic: "Meetings",
          format: "truefalse",
          text: "It is fine to invite everyone, just in case.",
          answer: false,
        },
      ],
    },
    doc: ({ bankId }) =>
      shell({
        title: "Effective Communication at Work",
        shortName: "Communication",
        short: "Write emails people read, run meetings that decide things and give feedback that helps.",
        why: "Unclear messages cost time twice: once to write, and again to untangle.",
        outcomes: [
          "Write clear, short emails",
          "Run a meeting that ends in decisions",
          "Give useful feedback",
        ],
        category: "Working with people",
        minutes: 30,
        cpd: 0.5,
        icon: ["speech", "blue"],
        audience: "Everyone",
        modules: [
          part("co-part-one", "Writing", "Emails and messages that get read and acted on.", [
            page(
              "co-page-email",
              "Emails people read",
              "Lead with what you need. Busy readers decide in the first line whether to read on.",
              [
                S("co", [
                  ["Say what you need first", '"Can you approve the new rota by Friday?"'],
                  ["Give the reason briefly", "One or two sentences."],
                  [
                    "Make the subject line work",
                    '"Decision needed by Friday: new rota" beats "Quick question".',
                  ],
                ]),
                C(
                  "co",
                  "key",
                  "Short words, short sentences.",
                  "Plain writing is quicker to read and harder to misunderstand.",
                ),
              ],
              ["Writing clearly"],
              [0],
            ),
            page(
              "co-page-rewrite",
              "Before and after",
              "One email, rewritten so the reader knows at once what to do.",
              [
                E(
                  "co",
                  "Rewriting a request",
                  [
                    ["The first draft starts with two paragraphs of background.", false],
                    ["The request is moved to the first line, with a date.", true],
                    ["The background is cut to two sentences.", true],
                  ],
                  "The reply came back the same morning, instead of after two reminders.",
                ),
              ],
              ["Writing clearly"],
              [0],
            ),
            check(
              "co-check-one",
              bankId,
              "Writing clearly",
              "Three quick questions on writing. They never count.",
            ),
          ]),
          part(
            "co-part-two",
            "Meetings and feedback",
            "Talking it through, and helping each other improve.",
            [
              page(
                "co-page-meetings",
                "Meetings that decide things",
                "A meeting is for deciding. If it is only to share news, send a message instead.",
                [
                  S("co", [
                    ["Share the purpose beforehand", '"By the end we will have chosen a supplier."'],
                    ["Invite only who you need", "Others can read the notes."],
                    ["End with actions", "Who does what, by when."],
                  ]),
                  QB(
                    "co",
                    "A meeting is only to give the team an update nobody needs to discuss. What's better?",
                    [
                      [
                        "Send the update in writing",
                        true,
                        "Yes. It saves everyone's time, and people can read it when it suits them.",
                      ],
                      [
                        "Hold the meeting anyway",
                        false,
                        "If there is nothing to decide or discuss, a written update does the job faster.",
                      ],
                    ],
                  ),
                ],
                ["Meetings"],
                [1],
              ),
              page(
                "co-page-feedback",
                "Giving feedback that helps",
                "Be specific, be timely and talk about what happened, not the person.",
                [
                  T(
                    "co",
                    '"Great job" is pleasant but tells someone little. "Your summary at the start meant the client agreed in five minutes" tells them what to keep doing.',
                  ),
                  C(
                    "co",
                    "note",
                    "Situation, behaviour, impact.",
                    "Describe the moment, what they did and the effect it had. It works for praise and for problems.",
                  ),
                ],
                ["Meetings"],
                [2],
              ),
            ],
          ),
        ],
      }),
  },
  {
    key: "environment",
    doc: () =>
      shell({
        title: "Environmental Awareness at Work",
        shortName: "Environment",
        short: "Cut waste, save energy and play your part in your organisation's environmental goals.",
        why: "Small changes, made by everyone, add up to a large part of an organisation's footprint.",
        outcomes: ["Reduce waste at work", "Save energy day to day", "Know your organisation's commitments"],
        category: "Environment",
        minutes: 25,
        cpd: 0.5,
        icon: ["leaf", "olive"],
        audience: "Everyone",
        modules: [
          part("en-part-one", "Waste and resources", "Using less and sorting what's left.", [
            page(
              "en-page-waste",
              "Reduce, reuse, recycle",
              "The best waste is the waste that never happens. Recycling comes last, not first.",
              [
                S("en", [
                  ["Reduce", "Print less, buy only what is needed, choose products with less packaging."],
                  ["Reuse", "Refillable bottles and cups, reused boxes and folders."],
                  ["Recycle", "Sort what's left into the right bins."],
                ]),
                C(
                  "en",
                  "fault",
                  "Contamination ruins recycling.",
                  "Food in the paper bin can send the whole load to landfill. Rinse and sort.",
                ),
              ],
              [],
              [0],
            ),
            page(
              "en-page-bins",
              "Which bin?",
              "A quick guide to the bins most workplaces have.",
              [
                T(
                  "en",
                  "Paper and card, mixed recycling, food waste and general waste are the usual four. Batteries and electricals always go to a separate collection.",
                ),
                QB("en", "Where does a coffee cup with a plastic lining go?", [
                  [
                    "The bin your workplace marks for cups, or general waste",
                    true,
                    "Right. Most lined cups can't go in paper recycling.",
                  ],
                  [
                    "Paper recycling",
                    false,
                    "The plastic lining usually stops it being recycled with paper.",
                  ],
                ]),
              ],
              [],
              [0],
            ),
          ]),
          part("en-part-two", "Energy", "Everyday habits that save energy.", [
            page(
              "en-page-energy",
              "Saving energy day to day",
              "Lights, screens and heating left on overnight are the easiest savings to make.",
              [
                S("en", [
                  ["Switch off at the end of the day", "Screens, lights and chargers."],
                  ["Close windows when the heating is on", "And report heating that can't be controlled."],
                  ["Use stairs for short trips", "Lifts use a surprising amount of energy."],
                ]),
                C(
                  "en",
                  "key",
                  "Report waste you can't fix.",
                  "Lights that can't be switched off, leaking taps or broken thermostats: tell facilities.",
                ),
              ],
              [],
              [1],
            ),
            page(
              "en-page-goals",
              "Our commitments",
              "Know what your organisation has promised, and how your work contributes.",
              [
                T(
                  "en",
                  "Many organisations publish targets for energy, waste and travel. Ask your manager what yours are and how your team's work fits in.",
                ),
                E(
                  "en",
                  "A team's small change",
                  [
                    ["A team prints every report for its weekly meeting.", false],
                    ["They agree to share reports on screen instead.", true],
                  ],
                  "They saved around 6,000 sheets of paper in a year.",
                ),
              ],
              [],
              [2],
            ),
          ]),
        ],
      }),
  },
];
