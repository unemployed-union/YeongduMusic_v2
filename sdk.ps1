$sdk = "$env:LOCALAPPDATA\Android\Sdk"

[Environment]::SetEnvironmentVariable(
    "ANDROID_HOME",
    $sdk,
    "User"
)

$env:ANDROID_HOME = $sdk