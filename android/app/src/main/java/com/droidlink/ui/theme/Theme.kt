package com.droidlink.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val DarkColors = darkColorScheme(
    primary = Color(0xFF5B8CFF),
    secondary = Color(0xFF8B7CFF),
    background = Color(0xFF0B0E14),
    surface = Color(0xFF11161F),
    surfaceVariant = Color(0xFF161D29),
    onPrimary = Color.White,
    onBackground = Color(0xFFE6EDF5),
    onSurface = Color(0xFFE6EDF5),
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF2F5FE0),
    secondary = Color(0xFF6C5CE7),
    background = Color(0xFFF4F6FA),
    surface = Color.White,
    onBackground = Color(0xFF11161F),
    onSurface = Color(0xFF11161F),
)

@Composable
fun DroidLinkTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        content = content,
    )
}
