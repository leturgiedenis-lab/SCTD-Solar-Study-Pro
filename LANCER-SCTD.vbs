Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

root = fso.GetParentFolderName(WScript.ScriptFullName)
pyw = root & "\.venv\Scripts\pythonw.exe"
If Not fso.FileExists(pyw) Then
  pyw = "pythonw"
End If

scriptPath = root & "\debug\service_manager_v1\launch_sctd_production.py"
cmd = """" & pyw & """ """" & scriptPath & """"

shell.Run cmd, 0, False
