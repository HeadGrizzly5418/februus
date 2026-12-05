; Februus NSIS — бренд, политика, PATH, pentest-tools.
!ifndef BUILD_UNINSTALLER
!include "LogicLib.nsh"
!include "nsDialogs.nsh"

Var FebruusDialog
Var FebruusChkPath
Var FebruusChkTools
Var FebruusChkAutopilot
Var FebruusChkLegal
Var FebruusDoPath
Var FebruusDoTools
Var FebruusDoAutopilot
Var FebruusLegalOk

!macro customHeader
  !define MUI_BRANDINGTEXT "Februus · Kumo no Samurai"
  !define MUI_WELCOMEPAGE_TITLE "Добро пожаловать в Februus"
  !define MUI_WELCOMEPAGE_TEXT "AI IDE для разработки и исследований безопасности.$\r$\n$\r$\nМастер установки проведёт через политику использования, выбор папки и настройку Pentest Lab.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
  !define MUI_LICENSEPAGE_TEXT_TOP "Политика использования и отказ от ответственности"
  !define MUI_LICENSEPAGE_TEXT_BOTTOM "Прочитайте документ до конца. Установка продолжится только после «Принимаю»."
  !define MUI_DIRECTORYPAGE_TEXT_TOP "Куда установить Februus?"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "Папка установки"
  !define MUI_INSTFILESPAGE_TITLE "Устанавливаем Februus"
  !define MUI_INSTFILESPAGE_TITLE_FINISH "Установка завершена"
  !define MUI_FINISHPAGE_TITLE "Februus готов к работе"
  !define MUI_FINISHPAGE_TEXT "Установка завершена.$\r$\n$\r$\nЗапустите Februus и активируйте доступ кодом с email."
!macroend

!macro customInit
  StrCpy $FebruusDoPath ${BST_CHECKED}
  StrCpy $FebruusDoTools ${BST_CHECKED}
  StrCpy $FebruusDoAutopilot ${BST_CHECKED}
  StrCpy $FebruusLegalOk "0"
!macroend

Function FebruusLegalPage
  nsDialogs::Create 1018
  Pop $FebruusDialog
  ${IfThen} $FebruusDialog == error ${|} Abort ${|}

  ${NSD_CreateLabel} 0 0 100% 24u "Подтверждение условий"
  Pop $0

  ${NSD_CreateLabel} 0 28u 100% 40u "На предыдущем шаге вы ознакомились с политикой Februus. Подтвердите, что принимаете условия и будете использовать программу только в законных исследовательских целях."
  Pop $0

  ${NSD_CreateCheckbox} 0 76u 100% 16u "Я прочитал(а) политику, принимаю условия и подтверждаю ответственность за свои действия"
  Pop $FebruusChkLegal

  ${NSD_CreateLabel} 0 100u 100% 28u "Без этой галочки установка не может быть продолжена."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function FebruusLegalPageLeave
  ${NSD_GetState} $FebruusChkLegal $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $FebruusLegalOk "1"
    Return
  ${EndIf}
  MessageBox MB_ICONEXCLAMATION|MB_OK "Отметьте галочку подтверждения политики, чтобы продолжить установку."
  Abort
FunctionEnd

Function FebruusPentestPage
  nsDialogs::Create 1018
  Pop $FebruusDialog
  ${IfThen} $FebruusDialog == error ${|} Abort ${|}

  ${NSD_CreateLabel} 0 0 100% 28u "Дополнительно для режима Pentest / Memory Forensics"
  Pop $0

  ${NSD_CreateCheckbox} 0 32u 100% 14u "Добавить Februus и pentest-tools в PATH пользователя (рекомендуется)"
  Pop $FebruusChkPath
  ${NSD_Check} $FebruusChkPath

  ${NSD_CreateCheckbox} 0 52u 100% 14u "Установить Volatility 3 и WinPMEM (Python pip + загрузка winpmem.exe)"
  Pop $FebruusChkTools
  ${NSD_Check} $FebruusChkTools

  ${NSD_CreateCheckbox} 0 72u 100% 14u "Включить автопилот shell-команд для Pentest (vol3, npm, анализ)"
  Pop $FebruusChkAutopilot
  ${NSD_Check} $FebruusChkAutopilot

  ${NSD_CreateLabel} 0 96u 100% 36u "Volatility анализирует файл дампа (.raw/.dmp). WinPMEM снимает RAM — запускайте от имени администратора."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function FebruusPentestPageLeave
  ${NSD_GetState} $FebruusChkPath $FebruusDoPath
  ${NSD_GetState} $FebruusChkTools $FebruusDoTools
  ${NSD_GetState} $FebruusChkAutopilot $FebruusDoAutopilot
FunctionEnd

!macro customPageAfterChangeDir
  Page custom FebruusLegalPage FebruusLegalPageLeave
  Page custom FebruusPentestPage FebruusPentestPageLeave
!macroend

Function FebruusAppendDirToPath
  StrCpy $R1 "$R0"
  ${If} $0 == ""
    StrCpy $0 "$R1"
    Return
  ${EndIf}
  StrLen $R3 "$R1"
  StrCpy $R4 $0 -$R3
  ${If} $R4 == "$R1"
    Return
  ${EndIf}
  StrCpy $0 "$0;$R1"
FunctionEnd

!macro customInstall
  CreateDirectory "$INSTDIR\pentest-tools"

  FileOpen $9 "$INSTDIR\install-options.json" w
  FileWrite $9 "{$\r$\n"
  FileWrite $9 '  "legalAcceptedAtInstall": true,$\r$\n'
  FileWrite $9 '  "legalPolicyVersion": "1.0",$\r$\n'
  FileWrite $9 '  "addToPath": '
  ${If} $FebruusDoPath == ${BST_CHECKED}
    FileWrite $9 "true,$\r$\n"
  ${Else}
    FileWrite $9 "false,$\r$\n"
  ${EndIf}
  FileWrite $9 '  "installTools": '
  ${If} $FebruusDoTools == ${BST_CHECKED}
    FileWrite $9 "true,$\r$\n"
  ${Else}
    FileWrite $9 "false,$\r$\n"
  ${EndIf}
  FileWrite $9 '  "pentestAutopilot": '
  ${If} $FebruusDoAutopilot == ${BST_CHECKED}
    FileWrite $9 "true,$\r$\n"
  ${Else}
    FileWrite $9 "false,$\r$\n"
  ${EndIf}
  FileWrite $9 '  "terminalElevated": '
  ${If} $FebruusDoAutopilot == ${BST_CHECKED}
    FileWrite $9 "true,$\r$\n"
  ${Else}
    FileWrite $9 "false,$\r$\n"
  ${EndIf}
  FileWrite $9 '  "terminalShell": "powershell",$\r$\n'
  FileWrite $9 '  "pentestToolsDir": "'
  FileWrite $9 "$INSTDIR\pentest-tools"
  FileWrite $9 '",$\r$\n'
  FileWrite $9 '  "appDir": "'
  FileWrite $9 "$INSTDIR"
  FileWrite $9 '"$\r$\n'
  FileWrite $9 "}$\r$\n"
  FileClose $9

  ${If} $FebruusDoPath == ${BST_CHECKED}
    ReadRegStr $0 HKCU "Environment" "Path"
    StrCpy $R0 "$INSTDIR\pentest-tools"
    Call FebruusAppendDirToPath
    StrCpy $R0 "$INSTDIR"
    Call FebruusAppendDirToPath
    WriteRegExpandStr HKCU "Environment" "Path" $0
    System::Call 'user32::SendMessageTimeout(i 0xffff, i 0x001A, i 0, t "Environment", i 0, i 1000, *i .r1)'
  ${EndIf}

  ${If} $FebruusDoTools == ${BST_CHECKED}
    nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\pentest-tools\install-pentest-tools.ps1" -TargetDir "$INSTDIR\pentest-tools"'
    Pop $0
  ${EndIf}
!macroend

!endif

!macro customUnInstall
!macroend
