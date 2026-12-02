import en from "../../../../../messages/en/adminForms.json";
import { formCategories, questionTypes } from "../../../../../packages/native-parity/operations/management-contract";

export const formCategoryLabels = {
  id: formCategories,
  en: { survey: "Survey", quiz: "Quiz", feedback: "Feedback", registration: "Registration" },
};

const copy = en.ui;
export const formQuestionLabels = {
  id: questionTypes,
  en: {
    TEXT: copy.typeShortAnswer, PARAGRAPH: copy.typeParagraph,
    RADIO: copy.typeMultipleChoice, CHECKBOX: copy.typeCheckboxes, DROP_DOWN: copy.typeDropdown,
    FILE_UPLOAD: copy.typeFileUpload, SCALE: copy.typeScale, RATING: copy.typeRating,
    GRID_RADIO: copy.typeRadioGrid, GRID_CHECKBOX: copy.typeCheckboxGrid,
    DATE: copy.typeDate, TIME: copy.typeTime, SECTION: copy.typeSection, STATEMENT: copy.typeStatement,
  },
};
