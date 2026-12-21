const issues: Record<string, string> = {
  DIVIDE_BY_ZERO: "0으로 나눌 수 없습니다. 두 번째 값이나 조건을 확인하세요.",
  STEP_LIMIT: "실행 단계가 너무 많습니다. 반복하는 입력의 수를 줄이세요.",
  MODEL_LIMIT:
    "모델 호출 횟수 한도에 도달했습니다. 반복 안의 AI 블록을 확인하세요.",
  CALL_LIMIT: "함수 호출 또는 변경 제안 한도를 초과했습니다.",
  NUMBER_OVERFLOW: "계산 결과가 숫자 범위를 벗어났습니다.",
  PROPERTY_UNAVAILABLE: "이 객체에 사용할 수 있는 속성을 선택하세요.",
  MODEL_OUTPUT_REJECTED:
    "모델 결과를 사용할 수 없습니다. 출력 형식과 근거 설정을 확인한 뒤 다시 실행하세요.",
  MISSING_ARGUMENT: "계산에 필요한 값이 비어 있습니다.",
  EMPTY_COLLECTION: "목록이 비어 있습니다. 목록의 길이를 확인하세요.",
  OUTPUT_FIELD_REQUIRED: "호출한 함수에서 가져올 결과 속성을 선택하세요.",
  EMPTY_RESULT: "결과가 비어 있습니다. 출력으로 고른 블록을 확인하세요.",
  ACTION_INVALID: "현재 상태와 입력으로는 작업을 요청할 수 없습니다.",
  PERMISSION_DENIED:
    "이 단계에서 읽으려는 자료와 함수의 접근 권한을 확인하세요.",
  CONFLICT: "참조한 버전이 바뀌었습니다. 최신 버전을 확인하세요.",
  result_too_large: "결과가 너무 큽니다. 입력 수와 가져올 속성을 줄이세요.",
  execution_failed:
    "함수를 실행하지 못했습니다. 입력을 확인하거나 함수 작성자에게 문의하세요.",
};
export const diagnostic = (code: string) =>
  issues[code] ?? "입력과 실패한 단계의 설정을 확인하세요.";
